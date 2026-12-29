const mockConfig = { aiProvider: "anthropic" };
jest.mock("./config", () => ({ config: mockConfig }));
jest.mock("./ai-client", () => ({ askAI: jest.fn() }));

import { CHECK_MS, checkAI, checkSetup, plainFailure } from "./setup-check";

const answer = (status = 200) => jest.fn(async () => new Response("{}", { status })) as unknown as typeof fetch;

afterEach(() => {
  jest.useRealTimers();
  mockConfig.aiProvider = "anthropic";
});

describe("Check my setup", () => {
  it("says each service answered, with how long it took", async () => {
    const results = await checkSetup({ ask: async () => ({ text: "ready" }), get: answer() });
    expect(results.map((r) => r.name)).toEqual(["AI", "Wikipedia", "Wikidata", "MusicBrainz"]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(results[0].says).toMatch(/^Anthropic answered in \d+\.\d s\.$/);
    expect(results[1].says).toMatch(/^Wikipedia answered in/);
  });

  it("a turned-down key says to paste a new one", async () => {
    const [ai] = await checkSetup({ ask: async () => { throw new Error("401 invalid x-api-key"); }, get: answer() });
    expect(ai).toEqual({ name: "AI", ok: false, says: "Anthropic turned down the key. Paste a new key in Settings." });
  });

  it("an AI that never answers fails after the time allowed, not never", async () => {
    jest.useFakeTimers();
    const pending = checkAI(() => new Promise(() => undefined));
    jest.advanceTimersByTime(CHECK_MS);
    expect(await pending).toEqual({ name: "AI", ok: false, says: `Anthropic didn't answer within ${CHECK_MS / 1000} seconds. Check your internet connection, then try again.` });
  });

  it("a blocked fact source says what's missing without it, and never blames a key", async () => {
    const blocked = jest.fn(async () => { throw Object.assign(new TypeError("fetch failed"), { cause: new Error("getaddrinfo ENOTFOUND en.wikipedia.org") }); }) as unknown as typeof fetch;
    const [, wikipedia] = await checkSetup({ ask: async () => ({ text: "ready" }), get: blocked });
    expect(wikipedia.ok).toBe(false);
    expect(wikipedia.says).toBe("Wikipedia can't be reached from this computer. A school or work network, or a firewall, may be blocking it. Without it, facts will come from Wikidata, MusicBrainz and your own facts only.");
    const [, refused] = await checkSetup({ ask: async () => ({ text: "ready" }), get: answer(403) });
    expect(refused.says).not.toMatch(/key/);
  });

  it("with no AI chosen, nothing is asked", async () => {
    mockConfig.aiProvider = "none";
    const ask = jest.fn();
    expect(await checkAI(ask)).toMatchObject({ ok: true });
    expect(ask).not.toHaveBeenCalled();
  });

  it("an AI that answers with nothing isn't ready", async () => {
    const ai = await checkAI(async () => ({ text: " " }));
    expect(ai).toEqual({ name: "AI", ok: false, says: "Anthropic sent back an empty answer. Try again, and if it keeps happening, choose another model or AI in Settings." });
  });

  it("MusicBrainz asking to slow down reads as busy, not broken", async () => {
    const results = await checkSetup({ ask: async () => ({ text: "ready" }), get: answer(503) });
    expect(results[3].says).toMatch(/^MusicBrainz is busy/);
  });

  it("gives up its turn on the built-in AI once its time is over, so it never holds up a song", async () => {
    jest.useFakeTimers();
    const askAI = jest.requireMock("./ai-client").askAI as jest.Mock;
    askAI.mockReturnValue(new Promise(() => undefined));
    const pending = checkAI();
    const turn = askAI.mock.calls[0][1] as { obsolete: () => boolean };
    expect(turn.obsolete()).toBe(false);
    jest.advanceTimersByTime(CHECK_MS);
    await pending;
    expect(turn.obsolete()).toBe(true);
  });

  it("names being out of credit and being busy apart", () => {
    expect(plainFailure("Anthropic", new Error("Your credit balance is too low"), true)).toMatch(/out of credit/);
    expect(plainFailure("Anthropic", new Error("429 Too Many Requests"), true)).toMatch(/busy/);
  });
});

describe("Check my setup with an AI on this computer", () => {
  it("Ollama not answering says to open Ollama, not to check the internet", async () => {
    mockConfig.aiProvider = "ollama";
    const ai = await checkAI(async () => { throw new TypeError("fetch failed"); });
    expect(ai.says).toBe("Ollama didn't answer. Make sure the Ollama app is open on this computer, then try again.");
    mockConfig.aiProvider = "anthropic";
  });
});
