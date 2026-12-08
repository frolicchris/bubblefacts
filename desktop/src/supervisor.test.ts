import { EventEmitter } from "events";

jest.mock("electron", () => ({ utilityProcess: { fork: jest.fn() } }));
const forks: FakeProc[] = [];
class FakeProc extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  connected = true;
  kill = jest.fn();
  send = jest.fn();
}
jest.mock("child_process", () => ({
  spawn: jest.fn(() => {
    const p = new FakeProc();
    forks.push(p);
    return p;
  }),
}));

import fs from "fs";
import os from "os";
import path from "path";
import { Supervisor, Health, pruneLogs, serverEnv, SERVER_SETTINGS } from "./supervisor";

const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "bubblefacts-supervisor-"));
afterAll(() => fs.rmSync(logDir, { recursive: true, force: true }));

const health = (over: Record<string, unknown> = {}): Health =>
  ({ status: "ok", currentSong: null, eventsConnected: true, obsClients: 0, clients: [], lastQueueFetchAgeMs: 1000, facts: {}, ...over }) as Health;

let answer: () => Health | Error;
let sup: Supervisor;

beforeEach(() => {
  jest.useFakeTimers();
  forks.length = 0;
  answer = () => health();
  global.fetch = jest.fn(async () => {
    const a = answer();
    if (a instanceof Error) throw a;
    return { json: async () => a } as Response;
  }) as unknown as typeof fetch;
  sup = new Supervisor("server.js", logDir, "node");
  sup.restart({ PORT: "3000", AI_PROVIDER: "none" });
});
afterEach(() => {
  sup.stop();
  jest.useRealTimers();
});

const run = (ms: number) => jest.advanceTimersByTimeAsync(ms);
/** The server answers one health check, then dies */
const crashAfterGoodCheck = async () => {
  await run(5_000);
  forks[forks.length - 1].emit("exit", 1);
};

describe("starting the server", () => {
  it("spawns the bundled Node.js rather than forking, which Electron refuses with RunAsNode off", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { spawn } = require("child_process") as { spawn: jest.Mock };
    expect(spawn).toHaveBeenLastCalledWith("node", ["server.js"], expect.objectContaining({ stdio: ["ignore", "pipe", "pipe", "ipc"] }));
  });
});

describe("messages with the server", () => {
  it("passes on what the server says, and tells it what the app says", () => {
    const heard = jest.fn();
    sup.on("server-message", heard);
    forks[0].emit("message", { type: "twitch-about", login: "marlowkeys" });
    expect(heard).toHaveBeenCalledWith({ type: "twitch-about", login: "marlowkeys" });
    sup.tell({ type: "twitch-about-off" });
    expect(forks[0].send).toHaveBeenCalledWith({ type: "twitch-about-off" });
  });
});

describe("crash restarts (restart history)", () => {
  it("backs off and reaches failing when the server crashes after each good health check", async () => {
    for (let i = 0; i < 4; i++) {
      await crashAfterGoodCheck();
      await run(70_000); // longer than the longest backoff, so it has relaunched
    }
    expect(sup.status.state).toBe("running");
    await crashAfterGoodCheck(); // the 5th within ten minutes
    expect(sup.status.state).toBe("failing");
  });

  it("waits longer after each crash instead of restarting every 2 seconds", async () => {
    await crashAfterGoodCheck(); // 1st: 1 s
    await run(1_000);
    expect(forks).toHaveLength(2);
    await crashAfterGoodCheck(); // 2nd: 2 s
    await run(1_900);
    expect(forks).toHaveLength(2);
    await run(100);
    expect(forks).toHaveLength(3);
    await crashAfterGoodCheck(); // 3rd: 4 s
    await run(3_900);
    expect(forks).toHaveLength(3);
    await run(100);
    expect(forks).toHaveLength(4);
  });

  it("forgets earlier crashes after several minutes of steady health", async () => {
    for (let i = 0; i < 3; i++) {
      await crashAfterGoodCheck();
      await run(10_000);
    }
    await run(6 * 60_000); // steady
    forks[forks.length - 1].emit("exit", 1);
    const before = forks.length;
    await run(1_000); // back to the first, 1 s wait
    expect(forks).toHaveLength(before + 1);
  });
});

describe("a degraded song-list connection", () => {
  const degraded = (poll: number | null | undefined, degradedReason = "no successful queue fetch recently") => () =>
    health({ status: "degraded", degradedReason, lastPollAttemptAgeMs: poll, pollIntervalMs: 15_000 });

  it("keeps the server running through an outage while the server keeps trying", async () => {
    answer = degraded(4_000);
    await run(10 * 60_000);
    expect(forks).toHaveLength(1);
    expect(sup.status.state).toBe("running");
    expect(sup.status.message).toMatch(/Reconnecting/);
  });

  it("restarts the server when its polling loop has stopped trying", async () => {
    answer = degraded(200_000);
    await run(3 * 60_000);
    expect(sup.status.restarts).toBe(1);
  });

  it("allows slow polling three misses before calling the loop stuck", async () => {
    answer = () => health({ status: "degraded", degradedReason: "no successful queue fetch recently", lastPollAttemptAgeMs: 400_000, pollIntervalMs: 300_000 });
    await run(10 * 60_000);
    expect(sup.status.restarts).toBe(0);
  });

  it("still restarts for a problem that isn't an outage, such as a song not followed", async () => {
    answer = degraded(4_000, "StreamElements is playing a song that isn't being followed");
    await run(3 * 60_000);
    expect(sup.status.restarts).toBe(1);
  });

  it("still restarts a server that doesn't report its attempts", async () => {
    answer = degraded(undefined);
    await run(3 * 60_000);
    expect(sup.status.restarts).toBe(1);
  });
});

describe("retrying the built-in AI on the processor", () => {
  const platform = Object.getOwnPropertyDescriptor(process, "platform") as PropertyDescriptor;
  beforeEach(() => {
    Object.defineProperty(process, "platform", { value: "win32" });
    sup.restart({ PORT: "3000", AI_PROVIDER: "builtin" });
  });
  afterEach(() => Object.defineProperty(process, "platform", platform));

  it("starts the new server only after the old one has exited", async () => {
    const old = forks[forks.length - 1];
    old.stdout.emit("data", "[Server] Listening on 3000\nBuilt-in model failed to load\n");
    await run(1_000);
    expect(old.kill).toHaveBeenCalled();
    expect(forks).toHaveLength(2); // restart() in beforeEach made the second; no third yet
    old.emit("exit", 1);
    await run(1);
    expect(forks).toHaveLength(3);
  });

  it("starts anyway if the old server never reports its exit", async () => {
    const old = forks[forks.length - 1];
    old.stdout.emit("data", "Built-in model failed to load\n");
    await run(9_000);
    expect(forks).toHaveLength(2);
    await run(2_000);
    expect(forks).toHaveLength(3);
  });
});

describe("log housekeeping", () => {
  const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "bubblefacts-logs-"));

  it("moves a songs.log over 1 MB aside and keeps three old ones", () => {
    const d = dir();
    fs.writeFileSync(path.join(d, "songs.log"), "x".repeat(1_100_000));
    fs.writeFileSync(path.join(d, "songs.1.log"), "one");
    fs.writeFileSync(path.join(d, "songs.2.log"), "two");
    fs.writeFileSync(path.join(d, "songs.3.log"), "three");
    pruneLogs(d);
    expect(fs.existsSync(path.join(d, "songs.log"))).toBe(false);
    expect(fs.statSync(path.join(d, "songs.1.log")).size).toBe(1_100_000);
    expect(fs.readFileSync(path.join(d, "songs.2.log"), "utf8")).toBe("one");
    expect(fs.readFileSync(path.join(d, "songs.3.log"), "utf8")).toBe("two");
    fs.rmSync(d, { recursive: true });
  });

  it("leaves a small songs.log alone", () => {
    const d = dir();
    fs.writeFileSync(path.join(d, "songs.log"), "short");
    pruneLogs(d);
    expect(fs.readFileSync(path.join(d, "songs.log"), "utf8")).toBe("short");
    fs.rmSync(d, { recursive: true });
  });

  it("prunes old daily logs when the date changes during a run", async () => {
    const d = dir();
    for (let n = 1; n <= 9; n++) fs.writeFileSync(path.join(d, `bubblefacts-2020-01-0${n}.log`), "old");
    jest.setSystemTime(new Date("2026-03-01T23:59:00Z"));
    const s = new Supervisor("server.js", d, "node");
    s.note("first day");
    fs.writeFileSync(path.join(d, "bubblefacts-2020-02-01.log"), "old"); // one more file piles up before the date changes
    jest.setSystemTime(new Date("2026-03-02T00:01:00Z"));
    s.note("next day");
    const left = fs.readdirSync(d).filter((f) => f.startsWith("bubblefacts-"));
    expect(left).not.toContain("bubblefacts-2020-01-03.log");
    expect(left).toContain("bubblefacts-2020-02-01.log");
    fs.rmSync(d, { recursive: true });
  });
});

describe("log writing", () => {
  it("writes lines through one stream and has them all on disk after stop", async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "bubblefacts-logs-"));
    const append = jest.spyOn(fs, "appendFileSync");
    const s = new Supervisor("server.js", d, "node");
    for (let n = 0; n < 50; n++) s.note(`line ${n}`);
    s.stop();
    jest.useRealTimers();
    await s.whenLogsWritten();
    const file = fs.readdirSync(d).find((f) => f.startsWith("bubblefacts-")) as string;
    expect(fs.readFileSync(path.join(d, file), "utf8").trim().split("\n")).toHaveLength(50);
    expect(append).not.toHaveBeenCalled();
    append.mockRestore();
    fs.rmSync(d, { recursive: true });
  });
});

describe("serverEnv", () => {
  it("keeps the system's variables but none of the server's settings from outside the app", () => {
    const env = serverEnv({ PATH: "/usr/bin", HOME: "/home/x", OPENAI_BASE_URL: "http://elsewhere", SHARE_FACTS_URL: "http://elsewhere", FACT_VERIFICATION: "off" }, { AI_PROVIDER: "builtin" });
    expect(env).toEqual({ PATH: "/usr/bin", HOME: "/home/x", AI_PROVIDER: "builtin" });
  });

  it("the app's own settings win", () => {
    expect(serverEnv({ PORT: "9999" }, { PORT: "3000" })).toEqual({ PORT: "3000" });
  });

  it("names every setting the fact server reads", () => {
    const dir = path.join(__dirname, "../../backend/src");
    const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    const source = files.map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
    const read = new Set([
      ...[...source.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]),
      ...[...source.matchAll(/process\.env\["([A-Z][A-Z0-9_]+)"\]/g)].map((m) => m[1]),
      ...[...source.matchAll(/(?:requireEnv|intEnv|numberEnv|oneOf)\(\s*"([A-Z][A-Z0-9_]+)"/g)].map((m) => m[1]),
    ]);
    expect(read.size).toBeGreaterThan(50);
    expect([...read].filter((name) => !SERVER_SETTINGS.has(name))).toEqual([]);
  });
});
