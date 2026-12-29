import WebSocket from "ws";
import type { AskChannel } from "./ipc-channels";
import type { PlainOptions } from "./plain-errors";
import type { Settings } from "./settings";

// "Connect ai_licia" (#669): asks ai_licia Desktop on this computer for the channel name and API key that "Share song
// facts with other apps" needs, so nobody copies a key. The streamer answers in ai_licia's own window.
// Its documented messages (docs.getailicia.com, Local WebSocket, integration.auth):
// hello, welcome, request_access, then access_granted, access_denied or error.
// The key is never logged and never goes to the window.

/** Where the key is sent. Fixed: ai_licia's reply names no address, and one in it would be ignored */
export const AI_LICIA_ADDRESS = "https://api.getailicia.com/v1/events";
const PORT = 51743; // ai_licia Desktop's default; the host is always this computer
const CLIENT = { clientId: "bubblefacts", displayName: "BubbleFacts" };
const SCOPE = "rest.full"; // full use of the account's API: the only scope that gives the key sharing needs
const WELCOME_MS = 5000;   // ms to connect and be welcomed
const ANSWER_MS = 120_000; // ms for the streamer to answer; ai_licia's own limit is "short", with no number given
const MAX_MESSAGE_BYTES = 1024 * 1024;

const AGAIN = "then click Connect ai_licia again";
const NOT_RUNNING = `ai_licia Desktop isn't running on this computer. Open it and sign in, ${AGAIN}.`;
const NO_WELCOME = `ai_licia Desktop didn't answer. Quit it, open it and sign in, ${AGAIN}.`;
const NO_ANSWER = "No answer came from ai_licia. Click Connect ai_licia again, then choose Allow in ai_licia's window.";
const CLOSED = `ai_licia Desktop closed before you answered. Open it and sign in, ${AGAIN}.`;
const MALFORMED = `ai_licia Desktop sent an answer BubbleFacts didn't understand. Update both apps, ${AGAIN}, or turn on sharing and paste your key.`;
const QUITTING = "BubbleFacts is closing. Nothing was changed.";
const REFUSED = "ai_licia Desktop didn't allow it. Check its window for a message, then try again.";

/** ai_licia's documented denial reasons and error codes; any other gets REFUSED */
const REASONS = new Map([
  ["user_denied", "You chose Deny in ai_licia. Nothing was changed. To connect, click Connect ai_licia again and choose Allow."],
  ["timeout", NO_ANSWER],
  ["not_ready", `ai_licia Desktop isn't ready. Sign in to it, ${AGAIN}.`],
  ["request_pending", "ai_licia is already showing a request from BubbleFacts. Answer it in ai_licia's window. If there's none, wait a minute, then try again."],
  ["rate_limited", `ai_licia asked for a short break between requests. Wait a minute, ${AGAIN}.`],
  ["ui_unavailable", `ai_licia Desktop couldn't show its request. Open its window, ${AGAIN}.`],
  ...["missing_hello", "invalid_client_type", "invalid_client_id", "invalid_scope"].map((code): [string, string] => [code, MALFORMED]),
]);

/** `detail` is for the log */
export type AiLiciaAnswer = { ok: true; channel: string; key: string } | { ok: false; reason: string; detail: string };

export interface AskOptions {
  version: string;
  /** BubbleFacts is quitting */
  signal?: AbortSignal;
  /** Others in tests */
  port?: number;
  welcomeMs?: number;
  answerMs?: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
/** Goes in a request header; under 6 characters, reports wouldn't blank it out (secretsOf) */
const usableKey = (key: string) => /^[\x21-\x7e]{6,500}$/.test(key);
const usableChannel = (name: string) => /^\P{Cc}{1,100}$/u.test(name);
/** Only a short code is logged: anything else could hold what mustn't be */
const codeForLog = (code: string) => (/^[a-z_]{1,40}$/.test(code) ? code : "unknown code");

/** The channel and key, once the streamer chooses Allow. Never rejects; the connection is closed however it ends */
export function askAiLicia({ version, signal, port = PORT, welcomeMs = WELCOME_MS, answerMs = ANSWER_MS }: AskOptions): Promise<AiLiciaAnswer> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve({ ok: false, reason: QUITTING, detail: "quitting" });
    const socket = new WebSocket(`ws://127.0.0.1:${port}`, { maxPayload: MAX_MESSAGE_BYTES });
    let asked = false;
    let done = false;
    const finish = (answer: AiLiciaAnswer) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onQuit);
      // Not close(), which waits for the other side
      socket.terminate();
      resolve(answer);
    };
    const fail = (reason: string, detail: string) => finish({ ok: false, reason, detail });
    const refused = (code: string) => fail(REASONS.get(code) ?? REFUSED, codeForLog(code));
    const onQuit = () => fail(QUITTING, "quitting");
    const send = (type: string, payload: Record<string, unknown>) => socket.send(JSON.stringify({ type, payload }));
    let timer = setTimeout(() => fail(NO_WELCOME, "no welcome"), welcomeMs);
    signal?.addEventListener("abort", onQuit);

    socket.on("open", () => send("hello", { clientType: "integration", ...CLIENT, version }));
    // Kept after the end too: terminate() while connecting reports an error
    socket.on("error", (err: NodeJS.ErrnoException) => fail(err.code === "ECONNREFUSED" ? NOT_RUNNING : asked ? CLOSED : NO_WELCOME, err.code ?? "connection error"));
    socket.on("close", () => fail(CLOSED, "connection closed"));
    socket.on("message", (raw) => {
      if (done) return;
      let message: unknown;
      try {
        message = JSON.parse(String(raw));
      } catch {
        return fail(MALFORMED, "not JSON");
      }
      if (!isRecord(message)) return fail(MALFORMED, "not a message");
      const payload = isRecord(message.payload) ? message.payload : {};
      switch (message.type) {
        case "welcome": {
          if (asked) return;
          // Missing while signed out
          if (!Array.isArray(payload.capabilities) || !payload.capabilities.includes("integration.auth")) return refused("not_ready");
          asked = true;
          clearTimeout(timer);
          timer = setTimeout(() => fail(NO_ANSWER, "no answer"), answerMs);
          return send("request_access", { ...CLIENT, requestedScopes: [SCOPE] });
        }
        case "access_granted": {
          const key = text(payload.apiKey);
          const channel = text(payload.channelName);
          if (!asked || !usableKey(key) || !usableChannel(channel)) return fail(MALFORMED, "access_granted without a usable key and channel");
          return finish({ ok: true, channel, key });
        }
        case "access_denied":
          return refused(text(payload.reason));
        case "error":
          return refused(text(payload.code));
        // access_pending, and events for other clients: keep waiting
      }
    });
  });
}

export type SharingChanges = Pick<Settings, "shareFacts" | "shareUrl" | "shareChannel" | "shareKey">;

/** From main.ts: its checked `handle`, and the settings */
export interface AiLiciaConnectDeps {
  handle: (channel: AskChannel, listener: (e: unknown, ...args: unknown[]) => unknown) => void;
  version: () => string;
  /** False while saved keys wait to be read: nothing is saved meanwhile */
  settingsReady: () => boolean;
  /** Saves as Settings' Save does, the key encrypted, and makes it take effect */
  save: (changes: SharingChanges) => void;
  /** checks.ts's testSharing */
  test: (address: string, channel: string, key: string) => Promise<{ ok: true } | { ok: false; reason: string; detail?: string }>;
  /** What the window may see: no keys */
  state: () => unknown;
  note: (line: string) => void;
  /** A failure in plain words for the window; the technical side goes in the log */
  shown: (where: string, err: unknown, opts?: PlainOptions) => string;
  /** Another in tests */
  port?: number;
}

/** For the window; `state` once something was saved */
export interface ConnectResult {
  ok: boolean;
  message: string;
  state?: unknown;
}

/** Wires Connect ai_licia in (its window message); `stop` when BubbleFacts quits */
export function registerAiLiciaConnect(deps: AiLiciaConnectDeps): { stop: () => void } {
  const quit = new AbortController();
  let running: Promise<ConnectResult> | null = null;

  const connect = async (): Promise<ConnectResult> => {
    if (!deps.settingsReady()) return { ok: false, message: "BubbleFacts is still waiting to read your saved sign-in. Click Always Allow if your Mac asks, then try again." };
    const answer = await askAiLicia({ version: deps.version(), signal: quit.signal, port: deps.port });
    if (!answer.ok) {
      deps.note(`[App] Connect ai_licia: ${answer.detail}`);
      return { ok: false, message: answer.reason };
    }
    // Before the save: the test clears BubbleFacts' entry there, which would wipe a song just shared
    const test = await deps.test(AI_LICIA_ADDRESS, answer.channel, answer.key);
    if (quit.signal.aborted) return { ok: false, message: QUITTING };
    try {
      deps.save({ shareFacts: true, shareUrl: AI_LICIA_ADDRESS, shareChannel: answer.channel, shareKey: answer.key });
    } catch (err) {
      return { ok: false, message: deps.shown("Connect ai_licia", err, { fallback: "BubbleFacts couldn't save the connection. Try again." }) };
    }
    if (test.ok) return { ok: true, message: `Connected as ${answer.channel}. Sharing is on.`, state: deps.state() };
    deps.note(`[App] Connect ai_licia, test after Allow: ${test.detail ?? "refused"}`);
    return { ok: false, message: `Saved, and sharing is on, but the test didn't get through. ${test.reason}`, state: deps.state() };
  };

  // Repeated clicks, or a reloaded window, join the request already open
  deps.handle("connect-ai-licia", () => (running ??= connect().finally(() => (running = null))));
  return { stop: () => quit.abort() };
}
