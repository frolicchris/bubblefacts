import net, { AddressInfo } from "net";
import { WebSocket, WebSocketServer } from "ws";
import { AI_LICIA_ADDRESS, AiLiciaConnectDeps, askAiLicia, registerAiLiciaConnect, SharingChanges } from "./ai-licia-connect";

const KEY = "made-up-key-12345";
const GRANTED = { type: "access_granted", payload: { requestId: "req_1", apiKey: KEY, scopes: ["rest.full"], channelName: "madeupchannel" } };
const WELCOME = { type: "welcome", payload: { capabilities: ["events", "integration.auth"], authorizedScopes: [] } };

type Answer = (socket: WebSocket, message: { type: string }) => void;
const say = (socket: WebSocket, message: unknown) => socket.send(JSON.stringify(message));

const servers: WebSocketServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    for (const client of server.clients) client.terminate();
    await new Promise((r) => server.close(r));
  }
});

/** A stand-in for ai_licia Desktop: welcomes, then `onRequest` answers request_access; `onHello` replaces the welcome */
async function standIn(onRequest: Answer, onHello: Answer = (socket) => say(socket, WELCOME)) {
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  servers.push(server);
  const seen: Array<{ type: string }> = [];
  let connections = 0;
  const allClosed: Array<Promise<unknown>> = [];
  server.on("connection", (socket) => {
    connections++;
    allClosed.push(new Promise((r) => socket.on("close", r)));
    socket.on("message", (raw) => {
      const message = JSON.parse(String(raw)) as { type: string };
      seen.push(message);
      (message.type === "hello" ? onHello : onRequest)(socket, message);
    });
  });
  await new Promise((r) => server.on("listening", r));
  return { port: (server.address() as AddressInfo).port, seen, connections: () => connections, closed: () => Promise.all(allClosed) };
}

const reply = (message: unknown): Answer => (socket) => say(socket, message);
const silent: Answer = () => undefined;

describe("askAiLicia", () => {
  it("introduces itself, asks for rest.full only, and returns the channel and key", async () => {
    const app = await standIn((socket) => {
      say(socket, { type: "access_pending", payload: { requestId: "req_1" } });
      say(socket, { type: "ttsAmplitude", payload: { value: 0.4 } });
      say(socket, GRANTED);
    });
    await expect(askAiLicia({ version: "9.9.9", port: app.port })).resolves.toEqual({ ok: true, channel: "madeupchannel", key: KEY });
    expect(app.seen).toEqual([
      { type: "hello", payload: { clientType: "integration", clientId: "bubblefacts", displayName: "BubbleFacts", version: "9.9.9" } },
      { type: "request_access", payload: { clientId: "bubblefacts", displayName: "BubbleFacts", requestedScopes: ["rest.full"] } },
    ]);
    await app.closed();
  });

  // Each says what to do next, and leaves no socket open
  it.each<[string, Answer, RegExp]>([
    ["Deny", reply({ type: "access_denied", payload: { reason: "user_denied" } }), /Nothing was changed.*choose Allow/],
    ["a request that ran out in ai_licia", reply({ type: "access_denied", payload: { reason: "timeout" } }), /choose Allow/],
    ["a denial with a reason it doesn't know", reply({ type: "access_denied", payload: { reason: "constructor" } }), /try again/],
    ["a denial with no payload", reply({ type: "access_denied", payload: null }), /try again/],
    ["a request already showing", reply({ type: "error", payload: { code: "request_pending" } }), /Answer it/],
    ["too many requests", reply({ type: "error", payload: { code: "rate_limited" } }), /Wait a minute/],
    ["no window to ask in", reply({ type: "error", payload: { code: "ui_unavailable" } }), /Open its window/],
    ["signed out meanwhile", reply({ type: "error", payload: { code: "not_ready" } }), /Sign in/],
    ["a scope it no longer has", reply({ type: "error", payload: { code: "invalid_scope" } }), /Update/],
    ["ai_licia closed mid-request", (socket) => socket.close(), /closed before.*Open it/],
    ["ai_licia crashed mid-request", (socket) => socket.terminate(), /closed before.*Open it/],
    ["a reply that isn't JSON", (socket) => socket.send("<html>"), /didn't understand.*Update/],
    ["a reply that is null", reply(null), /didn't understand.*Update/],
    ["Allow with no key", reply({ type: "access_granted", payload: { channelName: "madeupchannel" } }), /didn't understand.*Update/],
    ["Allow with no channel", reply({ type: "access_granted", payload: { apiKey: KEY } }), /didn't understand.*Update/],
    ["a key that can't go in a request", reply({ type: "access_granted", payload: { apiKey: `${KEY}\r\nX-Other: 1`, channelName: "madeupchannel" } }), /didn't understand.*Update/],
    ["a channel with a line break", reply({ type: "access_granted", payload: { apiKey: KEY, channelName: "made\nup" } }), /didn't understand.*Update/],
  ])("explains %s", async (_name, onRequest, reason) => {
    const app = await standIn(onRequest);
    const r = await askAiLicia({ version: "1.0.0", port: app.port });
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(reason) });
    // Neither the window's text nor the log's holds anything ai_licia sent, but a short code
    expect(JSON.stringify(r)).not.toContain(KEY);
    await app.closed();
  });

  it("doesn't ask while ai_licia is signed out", async () => {
    const app = await standIn(silent, reply({ type: "welcome", payload: { capabilities: ["events"] } }));
    await expect(askAiLicia({ version: "1.0.0", port: app.port })).resolves.toMatchObject({ ok: false, reason: expect.stringMatching(/Sign in/) });
    expect(app.seen.map((m) => m.type)).toEqual(["hello"]);
    await app.closed();
  });

  it("takes no key it hasn't asked for", async () => {
    const app = await standIn(silent, reply(GRANTED));
    await expect(askAiLicia({ version: "1.0.0", port: app.port })).resolves.toMatchObject({ ok: false, reason: expect.stringMatching(/didn't understand/) });
    await app.closed();
  });

  it("asks once when welcomed twice", async () => {
    const app = await standIn(reply(GRANTED), (socket) => { say(socket, WELCOME); say(socket, WELCOME); });
    await expect(askAiLicia({ version: "1.0.0", port: app.port })).resolves.toMatchObject({ ok: true });
    await app.closed();
    expect(app.seen.filter((m) => m.type === "request_access")).toHaveLength(1);
  });

  it("stops waiting when nobody answers, and closes the connection", async () => {
    const app = await standIn(silent);
    await expect(askAiLicia({ version: "1.0.0", port: app.port, answerMs: 50 })).resolves.toMatchObject({ ok: false, reason: expect.stringMatching(/No answer.*choose Allow/) });
    await app.closed();
  });

  it("stops waiting for a welcome that never comes", async () => {
    const app = await standIn(silent, silent);
    await expect(askAiLicia({ version: "1.0.0", port: app.port, welcomeMs: 50 })).resolves.toMatchObject({ ok: false, reason: expect.stringMatching(/didn't answer.*Quit it/) });
    await app.closed();
  });

  it("stops waiting for a program on that port that never says a word", async () => {
    const sockets: net.Socket[] = [];
    const server = net.createServer((s) => void sockets.push(s));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    await expect(askAiLicia({ version: "1.0.0", port: (server.address() as AddressInfo).port, welcomeMs: 50 })).resolves.toMatchObject({ ok: false, reason: expect.stringMatching(/didn't answer/) });
    for (const s of sockets) s.destroy();
    await new Promise((r) => server.close(r));
  });

  it("says so when ai_licia isn't running", async () => {
    const free = net.createServer();
    await new Promise<void>((r) => free.listen(0, "127.0.0.1", r));
    const { port } = free.address() as AddressInfo;
    await new Promise((r) => free.close(r));
    await expect(askAiLicia({ version: "1.0.0", port })).resolves.toMatchObject({ ok: false, reason: expect.stringMatching(/isn't running.*Open it/) });
  });

  it("closes the connection when BubbleFacts quits", async () => {
    const quit = new AbortController();
    const app = await standIn(() => quit.abort());
    await expect(askAiLicia({ version: "1.0.0", port: app.port, signal: quit.signal })).resolves.toMatchObject({ ok: false });
    await app.closed();
  });
});

describe("Connect ai_licia", () => {
  function setup(port: number, over: Partial<AiLiciaConnectDeps> = {}) {
    const saved: SharingChanges[] = [];
    const notes: string[] = [];
    let listener: () => Promise<unknown> = async () => undefined;
    const feature = registerAiLiciaConnect({
      handle: (channel, l) => { if (channel === "connect-ai-licia") listener = async () => l(null); },
      version: () => "1.0.0",
      settingsReady: () => true,
      save: (changes) => void saved.push(changes),
      test: async () => ({ ok: true }),
      state: () => ({ settings: { shareKeySet: true } }),
      note: (line) => void notes.push(line),
      shown: () => "Couldn't save. Try again.",
      port,
      ...over,
    });
    return { click: () => listener(), saved, notes, feature };
  }

  it("saves the address, channel and key, turns sharing on, and never hands the window the key", async () => {
    // The key goes to the address below only, whatever a reply claims
    const app = await standIn(reply({ ...GRANTED, payload: { ...GRANTED.payload, url: "https://other.example.com/events" } }));
    const { click, saved, notes } = setup(app.port);
    const r = await click();
    expect(r).toEqual({ ok: true, message: expect.stringMatching(/madeupchannel/), state: { settings: { shareKeySet: true } } });
    expect(saved).toEqual([{ shareFacts: true, shareUrl: AI_LICIA_ADDRESS, shareChannel: "madeupchannel", shareKey: KEY }]);
    expect(new URL(AI_LICIA_ADDRESS)).toMatchObject({ protocol: "https:", hostname: "api.getailicia.com" });
    expect(JSON.stringify([r, notes])).not.toContain(KEY);
  });

  it("asks once for repeated clicks, then again after an answer", async () => {
    const app = await standIn((socket) => void setTimeout(() => say(socket, GRANTED), 30));
    const { click, saved } = setup(app.port);
    const [a, b, c] = await Promise.all([click(), click(), click()]);
    expect([b, c]).toEqual([a, a]);
    expect(app.connections()).toBe(1);
    expect(saved).toHaveLength(1);
    await click();
    expect(app.connections()).toBe(2);
  });

  it("changes nothing on Deny, and logs the reason's code", async () => {
    const app = await standIn(reply({ type: "access_denied", payload: { reason: "user_denied" } }));
    const { click, saved, notes } = setup(app.port);
    await expect(click()).resolves.toMatchObject({ ok: false, message: expect.stringMatching(/Deny/) });
    expect(saved).toEqual([]);
    expect(notes).toEqual(["[App] Connect ai_licia: user_denied"]);
  });

  it("logs no text of ai_licia's that isn't a short code", async () => {
    const app = await standIn(reply({ type: "error", payload: { code: `leaked ${KEY}`, message: KEY } }));
    const { click, notes } = setup(app.port);
    const r = await click();
    expect(JSON.stringify([r, notes])).not.toContain(KEY);
  });

  it("keeps what ai_licia allowed when its service can't be reached, and says so", async () => {
    const app = await standIn(reply(GRANTED));
    const { click, saved } = setup(app.port, { test: async () => ({ ok: false, reason: "Try again in a minute.", detail: "HTTP 503" }) });
    await expect(click()).resolves.toMatchObject({ ok: false, message: expect.stringMatching(/^Saved.*Try again in a minute/), state: expect.anything() });
    expect(saved).toHaveLength(1);
  });

  it("says a failed save in plain words, and can be tried again", async () => {
    const app = await standIn(reply(GRANTED));
    const { click } = setup(app.port, { save: () => { throw new Error("ENOSPC"); } });
    await expect(click()).resolves.toEqual({ ok: false, message: "Couldn't save. Try again." });
    await click();
    expect(app.connections()).toBe(2);
  });

  it("doesn't ask while saved keys wait to be read, as nothing could be saved", async () => {
    const app = await standIn(reply(GRANTED));
    const { click, saved } = setup(app.port, { settingsReady: () => false });
    await expect(click()).resolves.toMatchObject({ ok: false, message: expect.stringMatching(/Always Allow/) });
    expect([app.connections(), saved.length]).toEqual([0, 0]);
  });

  it("saves nothing once BubbleFacts is quitting", async () => {
    const app = await standIn(reply(GRANTED));
    let quit = () => {};
    const { click, saved, feature } = setup(app.port, { test: async () => { quit(); return { ok: true }; } });
    quit = feature.stop;
    await expect(click()).resolves.toMatchObject({ ok: false });
    expect(saved).toEqual([]);
  });
});
