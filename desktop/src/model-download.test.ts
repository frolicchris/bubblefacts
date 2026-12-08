jest.mock("./model", () => ({ ...jest.requireActual("./model"), downloadModel: jest.fn(), modelReady: jest.fn(() => false) }));

import { ChecksumMismatch, downloadModel, MODEL, modelReady } from "./model";
import { modelDownloader, ModelDownloadDeps, ModelDownloadProgress } from "./model-download";

const download = downloadModel as jest.MockedFunction<typeof downloadModel>;
const ready = modelReady as jest.MockedFunction<typeof modelReady>;

function setup(wanted = true) {
  const seen: ModelDownloadProgress[] = [];
  const deps: ModelDownloadDeps = {
    modelsDir: "/made-up/models",
    wanted: () => wanted,
    chosen: () => MODEL,
    quitting: () => false,
    progress: (p) => seen.push(p),
    ready: jest.fn(),
    changed: jest.fn(),
    shown: (_where, err) => `shown: ${err instanceof Error ? err.message : err}`,
  };
  return { deps, seen, downloader: modelDownloader(deps) };
}

describe("the built-in AI's background download", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    download.mockReset();
    ready.mockReset().mockReturnValue(false);
  });
  afterEach(() => jest.useRealTimers());

  it("downloads nothing when the built-in AI isn't chosen, or the model is already there", async () => {
    await setup(false).downloader.ensure();
    ready.mockReturnValue(true);
    await setup().downloader.ensure();
    expect(download).not.toHaveBeenCalled();
  });

  it("says when the model is ready and clears its progress", async () => {
    download.mockResolvedValue();
    const { deps, downloader } = setup();
    await downloader.ensure();
    expect(deps.ready).toHaveBeenCalledTimes(1);
    expect(downloader.progress()).toBeNull();
  });

  it("shows why it stopped and tries again on its own after 30 seconds", async () => {
    download.mockRejectedValueOnce(new Error("connection reset")).mockResolvedValueOnce();
    const { deps, downloader } = setup();
    await downloader.ensure();
    expect(downloader.progress()?.error).toBe("shown: connection reset");
    await jest.advanceTimersByTimeAsync(29_999);
    expect(download).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(download).toHaveBeenCalledTimes(2);
    expect(deps.ready).toHaveBeenCalledTimes(1);
  });

  it("doesn't retry on its own after a checksum mismatch, only on Try again", async () => {
    download.mockRejectedValueOnce(new ChecksumMismatch()).mockResolvedValueOnce();
    const { deps, downloader } = setup();
    await downloader.ensure();
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(download).toHaveBeenCalledTimes(1);
    downloader.tryAgain();
    await jest.advanceTimersByTimeAsync(0);
    expect(download).toHaveBeenCalledTimes(2);
    expect(deps.ready).toHaveBeenCalledTimes(1);
  });

  it("stop cancels a pending retry and forgets the progress", async () => {
    download.mockRejectedValueOnce(new Error("connection reset"));
    const { downloader } = setup();
    await downloader.ensure();
    downloader.stop();
    expect(downloader.progress()).toBeNull();
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(download).toHaveBeenCalledTimes(1);
  });
});
