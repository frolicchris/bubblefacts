jest.mock("./config", () => ({
  config: { wnpHost: "127.0.0.1", wnpPort: 8899, nowPlayingPreset: "none", liveLearns: true },
  NOW_PLAYING_PRESETS: {},
}));

import { AddressInfo } from "net";
import { IncomingMessage } from "http";
import { WebSocket, WebSocketServer } from "ws";
import { listeningLine } from "./listening";
import { SSLQueueItem } from "./types";
import { readTrack, WhatsNowPlayingClient, WhatsNowPlayingOptions } from "./whatsnowplaying-client";
import { wnpAddress } from "./whatsnowplaying-address";

const PIXEL = "iVBORw0KGgo="; // stands in for the base64 PNGs WNP puts in every message

/** A v5 message's shape: every template variable is there, null when unknown, numbers as text, lists as lists */
const v5 = (over: Record<string, unknown> = {}) => ({
  acoustidid: null, album: "Harbor Lights", albumartist: null, artist: "The Example Band", artistwebsites: ["https://band.example"],
  bitrate: "320000", bpm: "124", date: "2019", deck: "1", duration: "215", duration_hhmmss: "00:03:35", genres: ["House"],
  has_video: false, hostname: "dj-laptop", httpport: "8899", isrc: ["ZZABC1900001"], musicbrainzartistid: ["11111111-aaaa-4aaa-8aaa-111111111111"],
  musicbrainzrecordingid: "22222222-bbbb-4bbb-8bbb-222222222222", title: "Tidewater Reel", track_received: new Date().toISOString().replace("Z", "000+00:00"),
  previoustrack: [{ artist: "The Example Band", title: "Tidewater Reel" }], coverimagebase64: PIXEL, artistlogobase64: PIXEL, ...over,
});
/** v4.0 has no duration, genres or track_received */
const v4 = (over: Record<string, unknown> = {}) => ({
  album: null, artist: "Made Up Quartet", artistwebsites: null, bpm: null, isrc: null, length: "190", musicbrainzartistid: null,
  musicbrainzrecordingid: null, title: "Paper Lanterns", previoustrack: [], coverimagebase64: PIXEL, ...over,
});

let server: WebSocketServer;
let port: number;
let client: WhatsNowPlayingClient | null;
let paths: string[];
/** What the stand-in sends a new connection, as WNP sends its last track */
let onConnect: (socket: WebSocket) => void;
let songs: Array<SSLQueueItem | null>;

async function listen(at = 0): Promise<void> {
  server = new WebSocketServer({ port: at, host: "127.0.0.1" });
  await new Promise((r) => server.once("listening", r));
  port = (server.address() as AddressInfo).port;
  server.on("connection", (socket: WebSocket, req: IncomingMessage) => {
    paths.push(req.url ?? "");
    onConnect(socket);
  });
}

async function closeServer(): Promise<void> {
  for (const c of server.clients) c.terminate();
  await new Promise((r) => server.close(r));
}

const send = (message: unknown) => {
  for (const c of server.clients) c.send(typeof message === "string" ? message : JSON.stringify(message));
};

async function until(what: () => boolean): Promise<void> {
  const deadline = Date.now() + 4000;
  while (!what()) {
    if (Date.now() > deadline) throw new Error(`Waited too long for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

function make(options: WhatsNowPlayingOptions = {}): WhatsNowPlayingClient {
  client = new WhatsNowPlayingClient({ host: "127.0.0.1", port, minReconnectMs: 10, ...options });
  client.onCurrentSongChange((s) => songs.push(s));
  return client;
}
const titles = () => songs.map((s) => s?.song.title ?? null);

beforeEach(async () => {
  client = null;
  paths = [];
  songs = [];
  onConnect = () => undefined;
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  await listen();
});

afterEach(async () => {
  client?.disconnect();
  await closeServer();
  jest.restoreAllMocks();
});

describe("reading one message", () => {
  it("takes the song, its length and its IDs from a v5 message", () => {
    expect(readTrack(v5())?.song).toEqual({
      title: "Tidewater Reel", artist: "The Example Band", durationSeconds: 215, isrc: ["ZZABC1900001"],
      musicbrainzRecordingId: "22222222-bbbb-4bbb-8bbb-222222222222", musicbrainzArtistIds: ["11111111-aaaa-4aaa-8aaa-111111111111"],
    });
  });

  it("reads a v4 message, where most fields are null or missing", () => {
    expect(readTrack(v4())?.song).toEqual({ title: "Paper Lanterns", artist: "Made Up Quartet", durationSeconds: null });
  });

  it("copes with fields of another type", () => {
    expect(readTrack(v5({ artist: ["A", "B"], duration: { s: 1 }, isrc: "ZZABC1900002", musicbrainzrecordingid: 7, musicbrainzartistid: [null, 3] }))?.song)
      .toEqual({ title: "Tidewater Reel", artist: "Unknown", durationSeconds: null, isrc: ["ZZABC1900002"] });
    expect(readTrack(v5({ duration: 215 }))?.song.durationSeconds).toBe(215);
    expect(readTrack(v5({ duration: "soon" }))?.song.durationSeconds).toBeNull();
  });

  it("ignores a message without a usable title", () => {
    for (const title of [null, undefined, "", "  ", " - ", 12, ["Tidewater Reel"]]) expect(readTrack(v5({ title }))).toBeNull();
    for (const message of [{ last: true }, {}, [], null, "text", 4]) expect(readTrack(message)).toBeNull();
  });
});

it("reads a computer's name or address, and nothing with a port or path typed along", () => {
  expect(wnpAddress("127.0.0.1", 8899)).toBe("ws://127.0.0.1:8899/wsstream");
  expect(wnpAddress("dj-laptop.local", 9000)).toBe("ws://dj-laptop.local:9000/wsstream");
  expect(wnpAddress("::1", 8899)).toBe("ws://[::1]:8899/wsstream");
  for (const host of ["", "http://dj-laptop", "dj-laptop:8899", "dj-laptop/wsstream", "a b", "user@host", "999.1.1.1"]) expect(wnpAddress(host, 8899)).toBeNull();
});

describe("following What's Now Playing", () => {
  it("shows the track sent on connect, then each new one", async () => {
    onConnect = (s) => s.send(JSON.stringify(v5()));
    await make().connect();
    await until(() => songs.length === 1);
    expect(paths).toEqual(["/wsstream"]);
    send(v5({ title: "Second Wind", artist: null }));
    await until(() => songs.length === 2);
    expect(titles()).toEqual(["Tidewater Reel", "Second Wind"]);
    expect(client!.toSong(songs[0]!)).toEqual({ title: "Tidewater Reel", artist: "The Example Band" });
    // No artist: marked, as a now playing file's line without one is
    expect(client!.toSong(songs[1]!)).toEqual({ title: "Second Wind", artist: "Unknown", titleOnly: true });
  });

  it("counts the same track sent again as one song, and ignores what isn't a track", async () => {
    await make().connect();
    for (const m of [v5(), v5({ bpm: "125" }), "not json", { last: true }, v5({ title: null }), v5(), v4()]) send(m);
    await until(() => titles().includes("Paper Lanterns"));
    expect(titles()).toEqual(["Tidewater Reel", "Paper Lanterns"]);
  });

  it("leaves out a track taken up long ago, and keeps following", async () => {
    onConnect = (s) => s.send(JSON.stringify(v5({ track_received: new Date(Date.now() - 16 * 60_000).toISOString() })));
    await make().connect();
    send(v4());
    await until(() => songs.length > 0);
    expect(titles()).toEqual(["Paper Lanterns"]);
  });

  it("keeps a long track on when a reconnect sends it again", async () => {
    onConnect = (s) => s.send(JSON.stringify(v5()));
    await make().connect();
    await until(() => songs.length === 1);
    const old = v5({ track_received: new Date(Date.now() - 60 * 60_000).toISOString() });
    onConnect = (s) => {
      s.send(JSON.stringify(old));
      s.send(JSON.stringify(v4()));
    };
    for (const c of server.clients) c.terminate();
    await until(() => songs.length > 1);
    expect(titles()).toEqual(["Tidewater Reel", "Paper Lanterns"]);
  });
});

describe("the connection", () => {
  it("says it isn't connected while What's Now Playing is closed, then connects by itself", async () => {
    await closeServer();
    const c = make();
    await expect(c.connect()).rejects.toThrow("ECONNREFUSED");
    expect(c.lastSuccessfulFetchAgeMs()).toBeNull();
    expect(c.lastPollAttemptAgeMs()).toBeLessThan(5000);
    expect(listeningLine(c)).toBe("");
    onConnect = (s) => s.send(JSON.stringify(v4()));
    await listen(port);
    await until(() => songs.length === 1);
    expect(c.isEventStreamConnected()).toBe(true);
    expect(c.lastSuccessfulFetchAgeMs()).toBe(0);
    expect(listeningLine(c)).toBe("Hearing What's Now Playing live");
    // Said once, not at every try
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("keeps the song over a short break, and ends it when the connection stays away", async () => {
    onConnect = (s) => s.send(JSON.stringify(v5()));
    const c = make({ songKeptMs: 300 });
    await c.connect();
    await until(() => songs.length === 1);
    for (const s of server.clients) s.terminate();
    await until(() => paths.length === 2 && c.isEventStreamConnected());
    send(v4());
    await until(() => songs.length === 2);
    expect(titles()).toEqual(["Tidewater Reel", "Paper Lanterns"]);
    await closeServer();
    await until(() => songs.length === 3);
    expect(c.getCurrentSong()).toBeNull();
    await listen(port);
  });

  it("waits longer after each lost connection, and starts over once one has held", async () => {
    const delay = (c: WhatsNowPlayingClient) => (c as unknown as { reconnectDelayMs: number }).reconnectDelayMs;
    onConnect = (s) => s.terminate();
    const c = make({ stableMs: 200 });
    await c.connect();
    await until(() => paths.length >= 3);
    expect(delay(c)).toBeGreaterThanOrEqual(40);
    onConnect = () => undefined;
    await until(() => delay(c) === 10);
    expect(c.isEventStreamConnected()).toBe(true);
  });

  it("drops a message over the size limit, doesn't call that connected, and tries again", async () => {
    onConnect = (s) => s.send(JSON.stringify(v5({ coverimagebase64: "A".repeat(5000) })));
    const c = make({ maxMessageBytes: 2000 });
    await c.connect();
    await until(() => paths.length >= 2 && !c.isEventStreamConnected());
    expect(songs).toEqual([]);
    expect(c.lastSuccessfulFetchAgeMs()).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"));
  });

  it("closes its socket and leaves no timer behind when stopped", async () => {
    onConnect = (s) => s.send(JSON.stringify(v5()));
    const c = make();
    await c.connect();
    await until(() => songs.length === 1);
    const timers = c as unknown as Record<string, unknown>;
    c.disconnect();
    await until(() => server.clients.size === 0);
    expect([timers.reconnectTimer, timers.stableTimer, timers.endTimer, timers.ws]).toEqual([null, null, null, null]);
    expect(paths).toHaveLength(1);

    // Stopped while it waits to try again
    await closeServer();
    const waiting = make();
    await expect(waiting.connect()).rejects.toThrow();
    waiting.disconnect();
    expect((waiting as unknown as Record<string, unknown>).reconnectTimer).toBeNull();
    // Stopped mid-connect
    const connecting = make();
    const tried = connecting.connect();
    connecting.disconnect();
    await expect(tried).resolves.toBeUndefined();
    expect((connecting as unknown as Record<string, unknown>).reconnectTimer).toBeNull();
    await listen();
  });
});
