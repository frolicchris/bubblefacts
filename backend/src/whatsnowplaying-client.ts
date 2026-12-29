import WebSocket from "ws";
import { config } from "./config";
import { wnpAddress } from "./whatsnowplaying-address";
import { STALE_AFTER_MS } from "./now-playing-file";
import { SongSource } from "./song-source";
import { displayTitle, toSong } from "./song-mapping";
import { SSLQueueItem, SSLSong } from "./types";

// The song on now from What's Now Playing's own web server (SONG_SOURCE=whatsnowplaying, #661): ws://host:port/wsstream, v4 and v5
// It sends the last track on connect, then each new one, as one JSON object of its template variables, pictures included
// A stopped player sends nothing, {"last": true} means it is closing, and any value can be null
// (ARCHITECTURE.md: Song sources and YouTube titles)

const MIN_RECONNECT_MS = 1_000; // ms before the first reconnect, doubling each time
const MAX_RECONNECT_MS = 30_000; // ms, longest wait between reconnects
const STABLE_MS = 60_000; // ms a connection must hold before the wait resets
const HANDSHAKE_MS = 10_000; // ms to answer; a computer that is off never refuses, it just stays silent
const KEEP_ALIVE_MS = 30_000; // ms idle before the system checks the other end: WNP through 5.2 sends no pings and answers none
const SONG_KEPT_MS = 60_000; // ms the song stays on after a lost connection, so a blip doesn't restart its bubbles
const CHECK_MS = 10_000; // ms, a third of the time without a connection before health says so
const MAX_MESSAGE_BYTES = 64 * 1024 * 1024; // cover, logo, banner and thumbnail travel in the message as base64 PNG

export interface WhatsNowPlayingOptions {
  host?: string;
  port?: number;
  /** Tests only */
  minReconnectMs?: number;
  stableMs?: number;
  songKeptMs?: number;
  maxMessageBytes?: number;
}

const hasText = (s: string) => /[\p{L}\p{N}]/u.test(s);
/** A field as one line of text, or "" for null, a list or anything else */
const text = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
/** A field that is a list in some versions and one string in others */
const list = (value: unknown): string[] => (Array.isArray(value) ? value : [value]).map(text).filter(Boolean);

/** The track in one message as a queue entry, or null without a usable title */
export function readTrack(message: unknown): SSLQueueItem | null {
  if (!message || typeof message !== "object") return null;
  const m = message as Record<string, unknown>;
  const title = text(m.title);
  if (!hasText(title)) return null;
  const artist = text(m.artist);
  // Seconds; stored as text by WNP, so usually "215"
  const seconds = Number(text(m.duration) || (typeof m.duration === "number" ? m.duration : 0));
  const isrc = list(m.isrc);
  const [recordingId] = list(m.musicbrainzrecordingid);
  const artistIds = list(m.musicbrainzartistid);
  return {
    id: 0,
    songId: null,
    song: {
      title,
      artist: hasText(artist) ? artist : "Unknown",
      durationSeconds: seconds > 0 && Number.isFinite(seconds) ? seconds : null,
      ...(isrc.length ? { isrc } : {}),
      ...(recordingId ? { musicbrainzRecordingId: recordingId } : {}),
      ...(artistIds.length ? { musicbrainzArtistIds: artistIds } : {}),
    },
    nonlistSong: null,
    note: null,
    streamerId: 0,
    createdAt: "",
    requests: null,
  };
}

/** WNP (v5) took this track up too long ago to still be on: left over from an earlier set */
function leftOver(message: unknown): boolean {
  const at = Date.parse(text((message as Record<string, unknown>).track_received));
  return Date.now() - at > STALE_AFTER_MS;
}

export class WhatsNowPlayingClient implements SongSource {
  readonly name = "What's Now Playing";
  private readonly url: string;
  private readonly minReconnectMs: number;
  private readonly stableMs: number;
  private readonly songKeptMs: number;
  private readonly maxMessageBytes: number;
  private ws: WebSocket | null = null;
  private stopped = false;
  private connected = false;
  private reconnectDelayMs: number;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stableTimer: ReturnType<typeof setTimeout> | null = null;
  /** Ends the song once the connection has been gone a while */
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  private lastAttemptAt: number | null = null;
  private lastConnectedAt: number | null = null;
  private currentSong: SSLQueueItem | null = null;
  private currentKey: string | null = null;
  private onSongChange: ((current: SSLQueueItem | null) => void) | null = null;
  /** Last problem logged, so a closed WNP isn't logged every try */
  private lastProblem = "";

  constructor(options: WhatsNowPlayingOptions = {}) {
    this.url = wnpAddress(options.host ?? config.wnpHost, options.port ?? config.wnpPort) ?? "";
    this.minReconnectMs = this.reconnectDelayMs = options.minReconnectMs ?? MIN_RECONNECT_MS;
    this.stableMs = options.stableMs ?? STABLE_MS;
    this.songKeptMs = options.songKeptMs ?? SONG_KEPT_MS;
    this.maxMessageBytes = options.maxMessageBytes ?? MAX_MESSAGE_BYTES;
  }

  onCurrentSongChange(callback: (current: SSLQueueItem | null) => void): void {
    this.onSongChange = callback;
  }

  getCurrentSong(): SSLQueueItem | null {
    return this.currentSong;
  }

  /** While connected there is nothing to fetch: the next track arrives by itself */
  lastSuccessfulFetchAgeMs(): number | null {
    if (this.connected) return 0;
    return this.lastConnectedAt === null ? null : Date.now() - this.lastConnectedAt;
  }

  /** Tries to connect stand in for polls, so the app's watchdog doesn't restart the server over a closed WNP */
  lastPollAttemptAgeMs(): number | null {
    if (this.connected) return 0;
    return this.lastAttemptAt === null ? null : Date.now() - this.lastAttemptAt;
  }

  pollIntervalMs(): number {
    return CHECK_MS;
  }

  isEventStreamConnected(): boolean {
    return this.connected;
  }

  /** Never polls, so there is nothing to say while it is closed */
  listening(): string {
    return this.connected ? "Hearing What's Now Playing live" : "";
  }

  /** No sign-in to turn down */
  authRejected(): boolean {
    return false;
  }

  /** A track with no artist is marked, so its artist may be looked up by title alone */
  toSong(item: SSLQueueItem): SSLSong {
    const song = toSong(item);
    return /^unknown$/i.test(song.artist) ? { ...song, titleOnly: true } : song;
  }

  displayTitle(item: SSLQueueItem): string {
    return displayTitle(item);
  }

  /** Rejects when the first try fails; more tries follow by themselves */
  connect(): Promise<void> {
    this.stopped = false;
    return this.open();
  }

  disconnect(): void {
    this.stopped = true;
    this.connected = false;
    for (const timer of [this.reconnectTimer, this.stableTimer, this.endTimer]) if (timer) clearTimeout(timer);
    this.reconnectTimer = this.stableTimer = this.endTimer = null;
    // Not close(): WNP never reads from this socket, so it wouldn't answer the goodbye
    this.ws?.terminate();
    this.ws = null;
  }

  private open(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.lastAttemptAt = Date.now();
      const ws = new WebSocket(this.url, { handshakeTimeout: HANDSHAKE_MS, maxPayload: this.maxMessageBytes, perMessageDeflate: false });
      this.ws = ws;
      let problem = "";

      ws.on("upgrade", (res) => res.socket.setKeepAlive(true, KEEP_ALIVE_MS));
      ws.on("open", () => {
        this.connected = true;
        this.lastProblem = "";
        this.stableTimer = setTimeout(() => (this.reconnectDelayMs = this.minReconnectMs), this.stableMs);
        console.log("[WNP] Connected to What's Now Playing");
        resolve();
      });
      ws.on("message", (raw) => {
        if (this.ws === ws) this.handleMessage(raw.toString());
      });
      // "close" always follows "error"; reconnection happens there
      ws.on("error", (err: NodeJS.ErrnoException) => {
        // The code where there is one: the message can hold the computer's address, and logs can end up on stream
        problem = err.code ?? err.message;
        ws.terminate();
      });
      ws.on("close", () => {
        // Stopped, or replaced by a newer connection
        if (this.stopped || this.ws !== ws) return resolve();
        // A connection that broke on its own message never worked, so it doesn't count as reached
        if (this.connected && !problem) this.lastConnectedAt = Date.now();
        this.connected = false;
        if (this.stableTimer) clearTimeout(this.stableTimer);
        this.stableTimer = null;
        const why = problem || "it closed the connection";
        if (why !== this.lastProblem) console.warn(`[WNP] No connection to What's Now Playing (${why}); trying again until there is`);
        this.lastProblem = why;
        if (this.currentKey !== null) this.endTimer ??= setTimeout(() => this.apply(null), this.songKeptMs);
        this.scheduleReconnect();
        // Does nothing once open() has resolved
        reject(new Error(why));
      });
    });
  }

  private scheduleReconnect(): void {
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(delay * 2, MAX_RECONNECT_MS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open().catch(() => undefined);
    }, delay);
  }

  private handleMessage(raw: string): void {
    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    const entry = readTrack(message);
    if (!entry) return;
    // The same track again (every reconnect sends it) is the same song, however long it has been on
    if (keyOf(entry) !== this.currentKey && leftOver(message)) {
      console.log(`[WNP] The last track is over ${STALE_AFTER_MS / 60_000} minutes old; no song until the next one`);
      return this.apply(null);
    }
    this.apply(entry);
  }

  private apply(entry: SSLQueueItem | null): void {
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;
    const key = entry && keyOf(entry);
    if (key === this.currentKey) return;
    console.log(
      `[WNP] Song changed: "${this.currentSong ? this.displayTitle(this.currentSong) : "none"}" -> ` +
        `"${entry ? this.displayTitle(entry) : "none"}"`
    );
    this.currentKey = key;
    this.currentSong = entry;
    this.onSongChange?.(entry);
  }
}

const keyOf = (entry: SSLQueueItem) => `${entry.song.artist}\0${entry.song.title}`;
