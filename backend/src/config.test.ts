/** Which settings are required depends on where song requests come from */
import fs from "fs";
import os from "os";
import path from "path";

const SAVED = { ...process.env };
const KEYS = [
  "SONG_SOURCE", "SSL_STREAMER_NAME", "SSL_ACCESS_TOKEN", "SE_CHANNEL", "SE_JWT", "STREAMER_DISPLAY_NAME", "AI_PROVIDER",
  "NOW_PLAYING_FILE", "NOW_PLAYING_FORMAT", "NOW_PLAYING_PRESET", "WNP_HOST", "WNP_PORT", "OneDrive", "OneDriveConsumer", "OneDriveCommercial", "CREDIT_BUBBLE", "ANTHROPIC_API_KEY", "ANTHROPIC_MODEL",
];

function load(env: Record<string, string>) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, { AI_PROVIDER: "none" }, env);
  let config: typeof import("./config").config | undefined;
  jest.isolateModules(() => {
    // dotenv never overrides what's already set, and the tests set everything they read
    jest.doMock("dotenv", () => ({ config: () => ({}) }));
    config = require("./config").config;
  });
  return config!;
}

afterAll(() => {
  process.env = SAVED;
});

describe("config song source", () => {
  it("defaults to StreamerSongList and requires its settings", () => {
    expect(() => load({})).toThrow(/SSL_STREAMER_NAME/);
    const c = load({ SSL_STREAMER_NAME: "jane", SSL_ACCESS_TOKEN: "t" });
    expect(c).toMatchObject({ songSource: "streamersonglist", sslStreamerName: "jane", streamerDisplayName: "jane", seJwt: "" });
  });

  it("needs only the StreamElements token with SONG_SOURCE=streamelements", () => {
    expect(() => load({ SONG_SOURCE: "streamelements" })).toThrow(/SE_JWT/);
    const c = load({ SONG_SOURCE: "streamelements", SE_JWT: "jwt", SE_CHANNEL: "janeplays" });
    expect(c).toMatchObject({
      songSource: "streamelements",
      seJwt: "jwt",
      seChannel: "janeplays",
      sslAccessToken: "",
      // The channel name stands in for the streamer's name, for originals
      sslStreamerName: "janeplays",
      streamerDisplayName: "janeplays",
    });
    expect(load({ SONG_SOURCE: "streamelements", SE_JWT: "jwt", STREAMER_DISPLAY_NAME: "Jane" }).streamerDisplayName).toBe("Jane");
  });

  it("needs nothing with SONG_SOURCE=whatsnowplaying: this computer and its usual port", () => {
    expect(load({ SONG_SOURCE: "whatsnowplaying" })).toMatchObject({ songSource: "whatsnowplaying", wnpHost: "127.0.0.1", wnpPort: 8899, sslAccessToken: "", nowPlayingFile: "" });
    expect(load({ SONG_SOURCE: "whatsnowplaying", WNP_HOST: "192.168.1.20", WNP_PORT: "9000" })).toMatchObject({ wnpHost: "192.168.1.20", wnpPort: 9000 });
    expect(() => load({ SONG_SOURCE: "whatsnowplaying", WNP_HOST: "http://192.168.1.20:8899" })).toThrow(/WNP_HOST must be/);
    expect(() => load({ SONG_SOURCE: "whatsnowplaying", WNP_PORT: "70000" })).toThrow(/WNP_PORT must be/);
  });

  it("needs only the file with SONG_SOURCE=nowplaying, read as Artist - Title by default", () => {
    expect(() => load({ SONG_SOURCE: "nowplaying" })).toThrow(/NOW_PLAYING_FILE.*full path/);
    const file = path.join(os.tmpdir(), "nowplaying.txt");
    const c = load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_FILE: file, STREAMER_DISPLAY_NAME: "Jane" });
    expect(c).toMatchObject({
      songSource: "nowplaying",
      nowPlayingFile: file,
      nowPlayingFormat: "artist-title",
      nowPlayingPreset: "none",
      sslAccessToken: "",
      seJwt: "",
      streamerDisplayName: "Jane",
    });
    expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_FILE: file, NOW_PLAYING_FORMAT: "Title" }).nowPlayingFormat).toBe("title");
    expect(() => load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_FILE: file, NOW_PLAYING_FORMAT: "title-artist" })).toThrow(/NOW_PLAYING_FORMAT must be one of/);
  });

  it("uses Streamling's own file with the Streamling preset, and finds another name in its folder", () => {
    const folder = path.join(os.homedir(), "Documents", "streamling", "livetext");
    expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "streamling" }).nowPlayingFile).toBe(path.join(folder, "nowplaying-minimal.txt"));
    expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "streamling", NOW_PLAYING_FILE: "song.txt" }).nowPlayingFile).toBe(path.join(folder, "song.txt"));
    // A full path, or one from the home folder, is used as written
    const elsewhere = path.join(os.tmpdir(), "song.txt");
    expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "streamling", NOW_PLAYING_FILE: elsewhere }).nowPlayingFile).toBe(elsewhere);
    expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_FILE: "~/Music/song.txt" }).nowPlayingFile).toBe(path.join(os.homedir(), "Music", "song.txt"));
    expect(() => load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "lanternplayer", NOW_PLAYING_FILE: "x" })).toThrow(/NOW_PLAYING_PRESET must be one of/);
  });

  it("reads Streamling's line like a YouTube title, so a video's extra words are not an artist", () => {
    const { nowPlayingFormat } = load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "streamling" });
    expect(nowPlayingFormat).toBe("youtube-title");
    const read = (line: string) => require("./now-playing-file").parseNowPlaying(line, nowPlayingFormat);
    expect(read("Made Up Band - Fake Song")).toEqual({ artist: "Made Up Band", title: "Fake Song" });
    expect(read("Fake Song - Official Music Video")).toEqual({ artist: "Unknown", title: "Fake Song" });
    expect(read("Fake Song (Official Video)")).toEqual({ artist: "Unknown", title: "Fake Song" });
    expect(read("Fake Song")).toEqual({ artist: "Unknown", title: "Fake Song" });
  });

  it("follows What's Now Playing's file, read as its default line: a space, then Artist - Title", () => {
    const loaded = load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "whatsnowplaying" });
    expect(loaded).toMatchObject({
      nowPlayingPreset: "whatsnowplaying",
      nowPlayingFile: path.join(os.homedir(), "Documents", "WhatsNowPlaying", "now-playing.txt"),
      nowPlayingFolder: "",
      nowPlayingFormat: "artist-title",
    });
    const read = (line: string) => require("./now-playing-file").parseNowPlaying(line, loaded.nowPlayingFormat);
    // basic-plain.txt: "{% if artist %} {{ artist }} -{% endif %} {{ title }}"
    expect(read(" Made Up Band - Fake Song\n")).toEqual({ artist: "Made Up Band", title: "Fake Song" });
    expect(read(" Fake Song\n")).toEqual({ artist: "Unknown", title: "Fake Song" });
    // Emptied when What's Now Playing starts: no song
    expect(read("")).toBeNull();
  });

  it("follows VirtualDJ's history with the VirtualDJ preset, read as a tracklist", () => {
    expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "virtualdj" })).toMatchObject({
      nowPlayingPreset: "virtualdj",
      nowPlayingFile: path.join(os.homedir(), "Documents", "VirtualDJ", "History", "tracklist.txt"),
      nowPlayingFolder: "",
      nowPlayingFormat: "tracklist",
    });
  });

  it("follows Nightbot's whole folder with the Nightbot preset, reading YouTube titles", () => {
    const folder = path.join(os.homedir(), "Documents", "Nightbot");
    expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "nightbot" })).toMatchObject({
      nowPlayingPreset: "nightbot",
      nowPlayingFolder: folder,
      nowPlayingFile: "",
      nowPlayingFormat: "youtube-title",
    });
    // A file named in the settings is followed instead, in that folder; the format can still be set
    const named = load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "nightbot", NOW_PLAYING_FILE: "song.txt", NOW_PLAYING_FORMAT: "artist-title" });
    expect(named).toMatchObject({ nowPlayingFolder: "", nowPlayingFile: path.join(folder, "song.txt"), nowPlayingFormat: "artist-title" });
    expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_FILE: path.join(os.tmpdir(), "song.txt") })).toMatchObject({ nowPlayingFolder: "", nowPlayingFormat: "artist-title" });
    expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_FILE: path.join(os.tmpdir(), "song.txt"), NOW_PLAYING_FORMAT: "youtube-title" }).nowPlayingFormat).toBe("youtube-title");
  });

  it("looks for a preset's folder where now-playing-folder says (OneDrive's Documents, say)", () => {
    const moved = path.join(os.tmpdir(), "OneDrive", "Documents");
    jest.doMock("./now-playing-folder", () => ({ presetFolder: (folder: string[]) => path.join(moved, ...folder) }));
    try {
      expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "nightbot" })).toMatchObject({ nowPlayingFolder: path.join(moved, "Nightbot"), nowPlayingFile: "" });
      expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "nightbot", NOW_PLAYING_FILE: "song.txt" }).nowPlayingFile).toBe(path.join(moved, "Nightbot", "song.txt"));
      expect(load({ SONG_SOURCE: "nowplaying", NOW_PLAYING_PRESET: "streamling" }).nowPlayingFile).toBe(path.join(moved, "streamling", "livetext", "nowplaying-minimal.txt"));
    } finally {
      jest.dontMock("./now-playing-folder");
    }
  });

  it("ignores the now playing settings with the other sources", () => {
    expect(load({ SSL_STREAMER_NAME: "jane", SSL_ACCESS_TOKEN: "t", NOW_PLAYING_PRESET: "nightbot" })).toMatchObject({ nowPlayingFile: "", nowPlayingFolder: "" });
    expect(load({ SSL_STREAMER_NAME: "jane", SSL_ACCESS_TOKEN: "t", NOW_PLAYING_PRESET: "streamling" })).toMatchObject({ nowPlayingFile: "" });
  });

  it("refuses an unknown source", () => {
    expect(() => load({ SONG_SOURCE: "spotify" })).toThrow(/SONG_SOURCE must be one of/);
  });
});

describe("config credit bubble", () => {
  const base = { SSL_STREAMER_NAME: "jane", SSL_ACCESS_TOKEN: "t" };

  it("is on unless CREDIT_BUBBLE=off", () => {
    expect(load(base).creditBubble).toBe(true);
    expect(load({ ...base, CREDIT_BUBBLE: "on" }).creditBubble).toBe(true);
    expect(load({ ...base, CREDIT_BUBBLE: "off" }).creditBubble).toBe(false);
    expect(() => load({ ...base, CREDIT_BUBBLE: "sometimes" })).toThrow(/CREDIT_BUBBLE must be one of/);
  });
});

describe("config Anthropic model", () => {
  const base = { SSL_STREAMER_NAME: "jane", SSL_ACCESS_TOKEN: "t", AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "k" };

  it("defaults to claude-haiku-5-5 and takes ANTHROPIC_MODEL when set", () => {
    expect(load(base).anthropicModel).toBe("claude-haiku-5-5");
    expect(load({ ...base, ANTHROPIC_MODEL: "claude-test-model" }).anthropicModel).toBe("claude-test-model");
  });
});

describe("config docs", () => {
  const root = path.join(__dirname, "../..");
  const docs = fs.readFileSync(path.join(root, "docs/CONFIG.md"), "utf8");
  /** The switches read straight from the environment outside config.ts, listed under Developer switches */
  const SWITCHES = ["SECTION_SELECT", "RECEPTION_FILTER", "SERIES_SCOPE", "TIERED_SELECTION", "WORK_SCOPE", "COVER_SCOPE", "SCOPE_REPAIR", "QUALIFIER_REPAIR", "NODE_ENV", "PROMPT_STYLE", "CITE_SENTENCES", "WIKIPEDIA_CONTACT"];

  it("documents every setting config.ts reads", () => {
    const source = fs.readFileSync(path.join(__dirname, "config.ts"), "utf8");
    const read = new Set([
      ...[...source.matchAll(/process\.env\.([A-Za-z_]+)/g)].map((m) => m[1]),
      ...[...source.matchAll(/(?:requireEnv|intEnv|numberEnv|oneOf)\(\s*"([A-Za-z_]+)"/g)].map((m) => m[1]),
    ]);
    expect(read.size).toBeGreaterThan(50);
    expect([...read].filter((key) => !docs.includes("`" + key))).toEqual([]);
  });

  it("documents the developer switches", () => {
    const section = docs.split("## Developer switches")[1] ?? "";
    expect(SWITCHES.filter((key) => !docs.includes("`" + key + "`"))).toEqual([]);
    for (const key of SWITCHES.slice(0, 9)) expect(section).toContain("| `" + key + "` |");
  });
});
