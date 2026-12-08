jest.mock("./checks", () => ({ newerRelease: jest.fn() }));
jest.mock("./updater", () => ({ assetName: jest.fn(() => "made-up.dmg"), downloadUpdate: jest.fn(), startInstall: jest.fn() }));

import os from "os";
import path from "path";
import { newerRelease, Release } from "./checks";
import { registerSelfUpdate, SelfUpdateDeps } from "./self-update";
import { downloadUpdate, startInstall } from "./updater";

const newer = newerRelease as jest.MockedFunction<typeof newerRelease>;
const fetchUpdate = downloadUpdate as jest.MockedFunction<typeof downloadUpdate>;
const install = startInstall as jest.MockedFunction<typeof startInstall>;
const RELEASE: Release = {
  version: "9.9.9",
  url: "https://example.test/download",
  download: { name: "made-up.dmg", url: "https://example.test/made-up.dmg", size: 1, sumsUrl: "https://example.test/SHA256SUMS" },
};

function setup(store = false) {
  const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>();
  const deps: SelfUpdateDeps = {
    handle: (channel, listener) => void handlers.set(channel, listener),
    version: () => "1.0.0",
    updateChannel: () => "stable",
    packaged: true,
    storeApp: () => store,
    dataDir: os.tmpdir(),
    logsDir: path.join(os.tmpdir(), "bubblefacts-self-update-test-logs"),
    changed: jest.fn(),
    shown: (_where, err) => `shown: ${err instanceof Error ? err.message : err}`,
    note: jest.fn(),
    quitForInstall: jest.fn(),
  };
  const ask = (channel: string) => handlers.get(channel)?.(null);
  return { deps, ask, update: registerSelfUpdate(deps) };
}

describe("the in-app update", () => {
  beforeEach(() => {
    newer.mockReset().mockResolvedValue(RELEASE);
    fetchUpdate.mockReset();
    install.mockReset();
  });

  it("offers a newer release it finds", async () => {
    const { update } = setup();
    await update.check();
    expect(update.forWindow()).toEqual({ update: RELEASE, updating: { stage: "idle", progress: 0, error: "" } });
  });

  it("never checks, downloads or installs in a Store app", async () => {
    const { update, ask } = setup(true);
    await update.check();
    await ask("download-update");
    ask("install-update");
    expect(newer).not.toHaveBeenCalled();
    expect(fetchUpdate).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });

  it("downloads, then quits for the installer", async () => {
    fetchUpdate.mockResolvedValue("/made-up/updates/made-up.dmg");
    install.mockReturnValue({ started: true });
    const { deps, update, ask } = setup();
    await update.check();
    await ask("download-update");
    expect(update.forWindow().updating.stage).toBe("ready");
    ask("install-update");
    expect(install.mock.calls[0][0]).toBe("/made-up/updates/made-up.dmg");
    expect(deps.quitForInstall).toHaveBeenCalledTimes(1);
  });

  it("says why a download failed, and doesn't install", async () => {
    fetchUpdate.mockRejectedValue(new Error("network down"));
    const { update, ask } = setup();
    await update.check();
    await ask("download-update");
    expect(update.forWindow().updating).toEqual({ stage: "failed", progress: 0, error: "shown: network down" });
    ask("install-update");
    expect(install).not.toHaveBeenCalled();
  });

  it("stays open and logs the reason when the installer can't start", async () => {
    fetchUpdate.mockResolvedValue("/made-up/updates/made-up.dmg");
    install.mockReturnValue({ started: false, reason: "The installer couldn't start." });
    const { deps, update, ask } = setup();
    await update.check();
    await ask("download-update");
    ask("install-update");
    expect(deps.quitForInstall).not.toHaveBeenCalled();
    expect(deps.note).toHaveBeenCalledWith("[App] Update install: The installer couldn't start.");
    expect(update.forWindow().updating.stage).toBe("failed");
  });
});
