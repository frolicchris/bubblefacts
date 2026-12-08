import http from "http";
import { AddressInfo } from "net";
import { pullOllamaModel, PullStalled } from "./ollama-pull";

// A made-up Ollama: `answer` writes the reply to one pull
function fakeOllama(answer: (res: http.ServerResponse, body: string) => void): Promise<{ base: string; close: () => void; bodies: string[] }> {
  const bodies: string[] = [];
  const open = new Set<http.ServerResponse>();
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      bodies.push(body);
      open.add(res);
      answer(res, body);
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        bodies,
        close: () => {
          for (const r of open) r.destroy();
          server.close();
        },
      })
    )
  );
}

const line = (o: unknown) => JSON.stringify(o) + "\n";

describe("pullOllamaModel", () => {
  it("asks for progress lines and finishes on Ollama's success line", async () => {
    const ollama = await fakeOllama((res) => {
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      res.write(line({ status: "pulling manifest" }));
      res.write(line({ status: "pulling 6a0746a1ec1a", total: 2000, completed: 1000 }));
      res.end(line({ status: "success" }));
    });
    try {
      await expect(pullOllamaModel(ollama.base, "test-model", 1000)).resolves.toBeUndefined();
      expect(JSON.parse(ollama.bodies[0])).toEqual({ model: "test-model", stream: true });
    } finally {
      ollama.close();
    }
  });

  it("keeps waiting while progress keeps coming, however long the whole download takes", async () => {
    const ollama = await fakeOllama((res) => {
      res.writeHead(200);
      let sent = 0;
      const tick = setInterval(() => {
        sent++;
        if (sent < 12) res.write(line({ status: "pulling 6a0746a1ec1a", completed: sent }));
        else {
          clearInterval(tick);
          res.end(line({ status: "success" }));
        }
      }, 100);
    });
    try {
      // 12 lines 100 ms apart: 1.2 s in all, past the 1 s allowed between two lines.
      // The 10x margin between lines keeps a slow CI runner from looking like a stall (#640).
      await expect(pullOllamaModel(ollama.base, "test-model", 1000)).resolves.toBeUndefined();
    } finally {
      ollama.close();
    }
  });

  it("gives up when progress stops, and says so", async () => {
    const ollama = await fakeOllama((res) => {
      res.writeHead(200);
      res.write(line({ status: "pulling 6a0746a1ec1a", completed: 10 }));
      // ...and nothing more
    });
    try {
      const started = Date.now();
      await expect(pullOllamaModel(ollama.base, "test-model", 200)).rejects.toBeInstanceOf(PullStalled);
      expect(Date.now() - started).toBeLessThan(2000);
    } finally {
      ollama.close();
    }
  });

  it("gives up when Ollama never answers at all", async () => {
    const ollama = await fakeOllama(() => undefined);
    try {
      await expect(pullOllamaModel(ollama.base, "test-model", 200)).rejects.toBeInstanceOf(PullStalled);
    } finally {
      ollama.close();
    }
  });

  it("reports Ollama's own error line", async () => {
    const ollama = await fakeOllama((res) => {
      res.writeHead(200);
      res.write(line({ status: "pulling manifest" }));
      res.end(line({ error: "pull model manifest: file does not exist" }));
    });
    try {
      const err = await pullOllamaModel(ollama.base, "no-such-model", 1000).catch((e) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(PullStalled);
      expect(err.message).toBe('Ollama couldn\'t download "no-such-model".');
      expect(err.cause).toBe("pull model manifest: file does not exist");
    } finally {
      ollama.close();
    }
  });

  it("fails when the reply ends without Ollama saying it finished", async () => {
    const ollama = await fakeOllama((res) => {
      res.writeHead(200);
      res.end(line({ status: "pulling 6a0746a1ec1a", completed: 10 }));
    });
    try {
      await expect(pullOllamaModel(ollama.base, "test-model", 1000)).rejects.toThrow("stopped before");
    } finally {
      ollama.close();
    }
  });

  it("reports an HTTP failure", async () => {
    const ollama = await fakeOllama((res) => {
      res.writeHead(500);
      res.end("{}");
    });
    try {
      const err = await pullOllamaModel(ollama.base, "test-model", 1000).catch((e) => e);
      expect(err.cause).toBe("HTTP 500");
    } finally {
      ollama.close();
    }
  });
});
