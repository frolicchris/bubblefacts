jest.mock("./config", () => ({ config: { dataDir: "" } }));

import fs from "fs";
import os from "os";
import path from "path";
import { AiredFacts } from "./aired-facts";
import { ShownLog } from "./shown-log";
import { Fact } from "./types";

const fact = (text: string): Fact => ({ text, delaySeconds: 0, durationSeconds: 8, position: { top: "8%", left: "33%" } });
const song = { title: "Lantern Bay", artist: "Velvet Ferns" };

describe("facts marked wrong in the aired record", () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-aired-"))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const wrongOnes = (a: AiredFacts) => a.list().filter((e) => e.wrong).map((e) => e.text);

  it("are flagged, kept for reports, and still flagged after a restart", () => {
    const file = path.join(dir, "aired.json");
    const aired = new AiredFacts(file);
    const shown = new ShownLog(aired);
    shown.log(song, [fact("One."), fact("Requested by MadeUpViewer.")]);
    shown.newPlay();
    shown.log({ title: "Moth Parade", artist: "Velvet Ferns" }, [fact("One.")]);
    shown.wrong(song, [fact("One."), fact("Requested by MadeUpViewer.")]);
    expect(wrongOnes(aired)).toEqual(["One.", "Requested by a viewer."]);
    expect(new AiredFacts(file).list()).toEqual(aired.list());
    expect(aired.list()).toHaveLength(3);
  });

  it("Undo clears only what the last Wrong flagged", () => {
    const aired = new AiredFacts(path.join(dir, "aired.json"));
    const shown = new ShownLog(aired);
    shown.log(song, [fact("One."), fact("Two.")]);
    shown.wrong(song, [fact("One.")]);
    shown.wrong(song, [fact("Two.")]);
    shown.undoWrong();
    expect(wrongOnes(aired)).toEqual(["One."]);
  });
});
