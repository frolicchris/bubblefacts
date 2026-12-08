jest.mock("electron", () => ({ app: { getPath: () => "/tmp" }, safeStorage: { isEncryptionAvailable: () => false } }));
jest.mock("./settings", () => ({
  ...jest.requireActual("./settings"),
  saveSettings: jest.fn(),
  factsWhole: jest.fn(() => true),
  factsAreWhole: jest.fn(),
  factsSaveProblem: jest.fn(() => null),
}));

import fs from "fs";
import os from "os";
import path from "path";
import { BackupDeps, registerBackups } from "./backup-restore";
import { DEFAULTS, saveSettings, Settings } from "./settings";

let dir: string;

function setup(answers: { saveTo?: string; openFile?: string; confirm?: number }) {
  const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>();
  let settings: Settings = { ...DEFAULTS };
  const deps: BackupDeps = {
    handle: (channel, listener) => void handlers.set(channel, listener),
    dataDir: path.join(dir, "data"),
    backupsDir: path.join(dir, "backups"),
    documentsDir: () => dir,
    version: () => "1.0.0",
    settings: () => settings,
    useSettings: jest.fn((s: Settings) => (settings = s)),
    restored: jest.fn(),
    dialogs: {
      save: async () => ({ canceled: !answers.saveTo, filePath: answers.saveTo ?? "" }),
      open: async () => ({ canceled: !answers.openFile, filePaths: answers.openFile ? [answers.openFile] : [] }),
      ask: async () => ({ response: answers.confirm ?? 1, checkboxChecked: false }),
    },
    shown: (_where, err) => `shown: ${err instanceof Error ? err.message : err}`,
  };
  const ask = (channel: string) => handlers.get(channel)?.(null) as Promise<{ ok: boolean; message: string }>;
  registerBackups(deps);
  return { deps, ask };
}

describe("Back up and Restore", () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "bubblefacts-backup-restore-"));
    fs.mkdirSync(path.join(dir, "data"));
    (saveSettings as jest.Mock).mockClear();
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("does nothing when the save dialog is canceled", async () => {
    expect(await setup({}).ask("save-backup")).toEqual({ ok: false, message: "" });
    expect(fs.readdirSync(dir)).toEqual(["data"]);
  });

  it("saves a backup that Restore puts back: song facts, settings and all", async () => {
    const file = path.join(dir, "made-up-backup.json");
    fs.writeFileSync(path.join(dir, "data", "song-facts.json"), JSON.stringify([{ title: "Made-up Song", artist: "Made-up Artist", facts: ["A made-up fact."] }]));
    expect(await setup({ saveTo: file }).ask("save-backup")).toEqual({ ok: true, message: "Saved to made-up-backup.json." });

    fs.rmSync(path.join(dir, "data", "song-facts.json"));
    const { deps, ask } = setup({ openFile: file, confirm: 0 });
    expect(await ask("restore-backup")).toEqual({ ok: true, message: "Restored." });
    expect(JSON.parse(fs.readFileSync(path.join(dir, "data", "song-facts.json"), "utf8"))).toEqual([{ title: "Made-up Song", artist: "Made-up Artist", facts: ["A made-up fact."] }]);
    expect(deps.useSettings).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(deps.restored).toHaveBeenCalledTimes(1);
    // Backed up first, so the restore can be undone
    expect(fs.readdirSync(path.join(dir, "backups"))).toHaveLength(1);
  });

  it("changes nothing when the streamer clicks Cancel at the question", async () => {
    const file = path.join(dir, "made-up-backup.json");
    await setup({ saveTo: file }).ask("save-backup");
    const { deps, ask } = setup({ openFile: file, confirm: 1 });
    expect(await ask("restore-backup")).toEqual({ ok: false, message: "" });
    expect(deps.useSettings).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(deps.restored).not.toHaveBeenCalled();
  });

  it("says so when the chosen file isn't a backup", async () => {
    const file = path.join(dir, "not-a-backup.json");
    fs.writeFileSync(file, "not json");
    const { deps, ask } = setup({ openFile: file, confirm: 0 });
    const result = await ask("restore-backup");
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/^shown: /);
    expect(deps.restored).not.toHaveBeenCalled();
  });
});
