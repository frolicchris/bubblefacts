// Downloading a model into the musician's own Ollama, so they never run "ollama pull" themselves.
// Ollama streams one line of progress after another; a download of several GB takes longer than fetch
// waits for an answer that sends nothing until the end, so this reads the lines and gives up only when
// they stop coming

/** ms without a progress line before the download counts as stuck; Ollama sends one every second or so */
export const PULL_STALL_MS = 120_000;

export class PullStalled extends Error {}

/** Resolves when Ollama has the model; throws its own error line, an HTTP failure, or PullStalled */
export async function pullOllamaModel(base: string, model: string, stallMs = PULL_STALL_MS): Promise<void> {
  const stop = new AbortController();
  let stalled = false;
  let timer: NodeJS.Timeout | undefined;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      stop.abort();
    }, stallMs);
  };
  try {
    wait();
    const res = await fetch(`${base}/api/pull`, { method: "POST", body: JSON.stringify({ model, stream: true }), signal: stop.signal });
    if (!res.ok || !res.body) throw new Error(`Ollama couldn't download "${model}".`, { cause: `HTTP ${res.status}` });
    const decoder = new TextDecoder();
    let pending = "";
    let done = false;
    const reader = res.body.getReader();
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      wait();
      pending += decoder.decode(chunk.value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) done = readLine(line, model) || done;
    }
    if (!(readLine(pending, model) || done)) throw new Error(`Ollama stopped before "${model}" finished downloading.`);
  } catch (err) {
    if (stalled) throw new PullStalled(`Ollama stopped sending anything for ${Math.round(stallMs / 1000)} seconds while downloading "${model}".`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** True on Ollama's "success" line; throws on an error line */
function readLine(line: string, model: string): boolean {
  if (!line.trim()) return false;
  let msg: { status?: unknown; error?: unknown };
  try {
    msg = JSON.parse(line);
  } catch {
    return false;
  }
  if (typeof msg.error === "string") throw new Error(`Ollama couldn't download "${model}".`, { cause: msg.error });
  return msg.status === "success";
}
