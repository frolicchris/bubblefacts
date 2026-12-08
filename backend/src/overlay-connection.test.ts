import fs from "fs";
import path from "path";
import vm from "vm";

// The overlay script, run on a stand-in page: where it connects, what it shows and sends
const SCRIPT = fs.readFileSync(path.resolve(__dirname, "../../frontend/obs/obs-overlay.js"), "utf8");

/** `strangers`: how many of the first connections open but aren't BubbleFacts' ("talks": another app's message; "silent": nothing) */
function connectionsFrom(href: string, failFirst = 0, strangers: { count: number; kind: "talks" | "silent" } = { count: 0, kind: "silent" }): string[] {
  const url = new URL(href);
  const urls: string[] = [];
  const timers: Array<() => void> = [];
  const element = () => ({ classList: { add() {}, remove() {} }, appendChild() {}, append() {}, style: {} });
  class FakeSocket {
    onopen?: () => void;
    onclose?: () => void;
    onerror?: () => void;
    onmessage?: (e: { data: string }) => void;
    constructor(target: string) {
      urls.push(target);
      // Refuse the first few, like ports nothing listens on
      if (urls.length <= failFirst) timers.push(() => this.onclose?.());
      // Then another app's server: it accepts the connection, and closes it when asked
      else if (urls.length <= failFirst + strangers.count)
        timers.push(() => {
          this.onopen?.();
          if (strangers.kind === "talks") this.onmessage?.({ data: JSON.stringify({ type: "hot-reload" }) });
        });
    }
    closed = false;
    // Closes once, as a browser's: a second close() fires nothing
    close() { if (!this.closed) timers.push(() => this.onclose?.()); this.closed = true; }
  }
  vm.runInNewContext(SCRIPT, {
    location: { href, protocol: url.protocol, hostname: url.hostname, host: url.host, search: url.search },
    document: { getElementById: element, createElement: element, body: element(), documentElement: { dataset: {} } },
    window: { innerWidth: 1920, innerHeight: 1080, addEventListener() {} },
    WebSocket: FakeSocket,
    setTimeout: (fn: () => void) => timers.push(fn),
    clearTimeout: () => {},
    console,
  });
  while (timers.length && urls.length < 20) timers.shift()!();
  return urls;
}

describe("where the overlay connects", () => {
  it("reaches the app's server when OBS loads it as a Local file", () => {
    // OBS serves local files from http://absolute/<path>, never file://
    const urls = connectionsFrom("http://absolute/Users/jane/Library/Application%20Support/BubbleFacts/overlay/BubbleFacts.html");
    expect(urls[0]).toBe("ws://127.0.0.1:3000/ws");
  });

  it("does the same when a browser opens the file directly", () => {
    expect(connectionsFrom("file:///Users/jane/BubbleFacts.html")[0]).toBe("ws://127.0.0.1:3000/ws");
  });

  it("follows the server when the app had to move to another port", () => {
    const urls = connectionsFrom("http://absolute/Users/jane/BubbleFacts.html", 2);
    expect(urls.slice(0, 3)).toEqual(["ws://127.0.0.1:3000/ws", "ws://127.0.0.1:3001/ws", "ws://127.0.0.1:3002/ws"]);
  });

  it("moves on from another app's server on the port, whether it talks or says nothing", () => {
    for (const kind of ["talks", "silent"] as const) {
      const urls = connectionsFrom("http://absolute/Users/jane/BubbleFacts.html", 0, { count: 1, kind });
      expect(urls.slice(0, 2)).toEqual(["ws://127.0.0.1:3000/ws", "ws://127.0.0.1:3001/ws"]);
    }
  });

  it("uses the page's own server when loaded from a URL", () => {
    expect(connectionsFrom("http://127.0.0.1:3005/obs/obs-overlay.html")[0]).toBe("ws://127.0.0.1:3005/ws");
  });
});

/** Runs the overlay on a fake page, recording the bubbles it shows; `layout` "vertical": a 1080x1920 vertical page */
function overlay(layout = "") {
  const shown: string[] = [];
  /** Each bubble's spot, as the page placed it */
  const spots: Record<string, Record<string, unknown>> = {};
  // Bubbles taken off the page at once, without fading out
  const gone: string[] = [];
  const hidden: string[] = [];
  // Timers the overlay can cancel, as a browser's
  const timers: Array<{ id: number; fn: () => void }> = [];
  let timerId = 0;
  let socket: { onmessage?: (e: { data: string }) => void; onopen?: () => void } = {};
  const element = () => {
    const el: Record<string, unknown> = {
      classList: { add(c: string) { if (c === "hiding") hidden.push(String(el.text)); }, remove() {} },
      dataset: {},
      style: { setProperty() {} },
      appendChild() {},
      append(t: unknown) { if (typeof t === "string") { el.text = t; shown.push(t); spots[t] = el.style as Record<string, unknown>; } },
      addEventListener() {},
      remove() { if (el.text) gone.push(String(el.text)); },
      offsetWidth: 0,
    };
    return el;
  };
  class FakeSocket {
    constructor() { socket = this as typeof socket; }
    close() {}
  }
  /** The page's <html>, where the Style goes, and the style sheets the overlay adds to <head> */
  const root = { dataset: { layout } as Record<string, string> };
  const sheets: Array<{ textContent?: string }> = [];
  vm.runInNewContext(SCRIPT, {
    location: { href: "http://absolute/x.html", protocol: "http:", hostname: "absolute", host: "absolute", search: "" },
    document: { getElementById: element, createElement: element, body: element(), head: { appendChild: (el: { textContent?: string }) => sheets.push(el) }, documentElement: root, querySelector: () => null },
    window: layout === "vertical" ? { innerWidth: 1080, innerHeight: 1920, addEventListener() {} } : { innerWidth: 1920, innerHeight: 1080, addEventListener() {} },
    WebSocket: FakeSocket,
    setTimeout: (fn: () => void) => {
      timers.push({ id: ++timerId, fn });
      return timerId;
    },
    clearTimeout: (id: number) => {
      const i = timers.findIndex((t) => t.id === id);
      if (i >= 0) timers.splice(i, 1);
    },
    requestAnimationFrame: (fn: () => void) => fn(),
    console,
  });
  const song = { title: "Lost Boy", artist: "The Midnight" };
  const fact = (text: string, position: object = { top: "0%", left: "0%" }) => ({ text, delaySeconds: 0, durationSeconds: 5, position });
  const send = (msg: object) => socket.onmessage?.({ data: JSON.stringify(msg) });
  const run = () => { while (timers.length) timers.shift()!.fn(); };
  /** Fires only the timers already waiting: each fact's turn, in order, before any bubble's time runs out */
  const step = (n: number) => timers.splice(0, n).forEach((t) => t.fn());
  socket.onopen?.();
  // The server's first message, as on every connection
  send({ type: "style" });
  send({ type: "new_song", song });
  // The Now Playing banner's timers: out of the way, so `step` reaches the bubbles
  run();
  return { shown, hidden, gone, spots, send, run, step, song, fact, root, sheets };
}

describe("bubble Styles (issue #177)", () => {
  const colors = { background: "#ffffff", accent: "#ff8800", text: "#111111", label: "#111111", liveLearn: "#7a5200" };

  it("switches the Style live, without touching the bubbles", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Still here.")] });
    o.step(1);
    o.send({ type: "style", style: "retro" });
    expect(o.root.dataset.style).toBe("retro");
    expect(o.gone).toEqual([]);
    expect(o.shown).toEqual(["Still here."]);
  });

  it("shows the classic look for a Style it doesn't know, and bubbles still show", () => {
    const o = overlay();
    for (const style of ["neon", "", 42, null, "light\"] .popup-bubble { display: none } [x=\""]) {
      o.send({ type: "style", style });
      expect(o.root.dataset.style).toBe("classic");
    }
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Shown.")] });
    o.run();
    expect(o.shown).toEqual(["Shown."]);
  });

  it("applies the streamer's own colors on top of the Style, and drops them again", () => {
    const o = overlay();
    o.send({ type: "style", style: "minimal", colors });
    expect(o.root.dataset.style).toBe("minimal");
    expect(o.sheets).toHaveLength(1);
    const css = o.sheets[0].textContent ?? "";
    // No specificity: OBS's Custom CSS box still wins
    expect(css.startsWith(":where(html) {")).toBe(true);
    expect(css).toContain("--bf-bg-1: rgba(255, 255, 255, 1);");
    expect(css).toContain("--bf-accent: #ff8800;");
    expect(css).toContain("--bf-text: #111111;");
    // Dark text gets no dark shadow under it
    expect(css).toContain("--bf-text-shadow: none;");
    o.send({ type: "style", style: "minimal" });
    expect(o.sheets).toHaveLength(1);
    expect(o.sheets[0].textContent).toBe("");
  });

  it("ignores colors that aren't exactly #rrggbb, so nothing can be slipped into the page", () => {
    const o = overlay();
    o.send({ type: "style", style: "light", colors: { ...colors, accent: "red; } .popup-bubble { display: none } :root {" } });
    o.send({ type: "style", style: "light", colors: { ...colors, text: undefined } });
    expect(o.root.dataset.style).toBe("light");
    expect(o.sheets).toEqual([]);
  });

  describe("an imported look (issue #402)", () => {
    const look = { name: "Sunset Set", values: { "--bf-bg-1": "rgba(40, 10, 60, 0.95)", "--bf-text": "#ffffff", "--bf-font": "'Georgia', serif", "--bf-icon": "♪" } };

    it("goes on Classic in place of the Style and the streamer's colors, and comes off again", () => {
      const o = overlay();
      o.send({ type: "style", style: "minimal", colors });
      o.send({ type: "style", style: "minimal", colors, look });
      expect(o.root.dataset.style).toBe("classic");
      const css = o.sheets.map((s) => s.textContent).filter(Boolean);
      expect(css).toHaveLength(1);
      // No specificity: OBS's Custom CSS box still wins
      expect(css[0]!.startsWith(":where(html) {")).toBe(true);
      expect(css[0]).toContain("--bf-bg-1: rgba(40, 10, 60, 0.95);");
      expect(css[0]).toContain("--bf-font: 'Georgia', serif;");
      expect(css[0]).toContain('--bf-icon: "\\266a ";');
      o.send({ type: "style", style: "minimal", colors });
      expect(o.root.dataset.style).toBe("minimal");
      const after = o.sheets.map((s) => s.textContent).filter(Boolean);
      expect(after).toHaveLength(1);
      expect(after[0]).toContain("--bf-accent: #ff8800;");
    });

    it("leaves the icon to the app's Icon setting when one is chosen", () => {
      const o = overlay();
      o.send({ type: "style", style: "classic", icon: "heart", look });
      expect(o.root.dataset.icon).toBe("heart");
      expect(o.sheets.map((s) => s.textContent).join("")).not.toContain("--bf-icon");
    });

    it.each([
      ["a web address", { "--bf-bg-1": "url(https://example.com/a.png)" }],
      ["another setting's value", { "--bf-bg-1": "var(--bf-text)" }],
      ["a way out of the rule", { "--bf-bg-1": "red; } .popup-bubble { display: none } :root {" }],
      ["an import", { "--bf-font": "x; @import 'https://example.com/a.css'" }],
      ["a CSS escape that spells a function", { "--bf-bg-1": "image-se\\74(x)" }],
      ["an escaped icon", { "--bf-icon": '"\\266a "' }],
      ["a blank icon", { "--bf-icon": "\u3164" }],
      ["an icon that leaves its quotes", { "--bf-icon": '"' }],
      ["a text size", { "--bf-scale": "3" }],
      ["a property that isn't a --bf- setting", { display: "none" }],
      ["a selector as a name", { "--bf-x } .popup-bubble { opacity: 0 } :root { --y": "1" }],
      ["a value that isn't text", { "--bf-text": 5 }],
      ["no values", {}],
    ])("shows the streamer's Style instead of a look with %s, and bubbles still show", (_what, values) => {
      const o = overlay();
      o.send({ type: "style", style: "light", look: { name: "Bad", values: { ...look.values, ...values } } });
      o.send({ type: "style", style: "light", look: { name: "Bad", values } });
      expect(o.root.dataset.style).toBe("light");
      expect(o.sheets.map((s) => s.textContent ?? "").join("")).toBe("");
      o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Shown.")] });
      o.run();
      expect(o.shown).toEqual(["Shown."]);
    });
  });

  it("changes the bubble size live, and ignores a size that would be unreadable or cover the stream", () => {
    const o = overlay();
    o.send({ type: "style", style: "classic", scale: 1.25, verticalScale: 1.5 });
    expect(o.sheets).toHaveLength(1);
    expect(o.sheets[0].textContent).toContain("--bf-scale: 1.25;");
    expect(o.sheets[0].textContent).toContain("--bf-vertical-scale: 1.5;");
    // No specificity, so OBS's Custom CSS still wins
    expect(o.sheets[0].textContent).toMatch(/^:where\(html\) \{/);
    for (const scale of [0.1, 9, "2; } .popup-bubble { display: none } :root {", null]) {
      o.send({ type: "style", style: "classic", scale });
      expect(o.sheets[0].textContent).toBe("");
    }
  });
});

describe("the vertical overlay (issue #175)", () => {
  const landscape = { top: "8%", left: "33%" };
  const vertical = { top: "15%" };

  it("puts each bubble in its vertical spot", () => {
    const o = overlay("vertical");
    o.send({ type: "facts_ready", song: o.song, facts: [{ ...o.fact("Tall.", landscape), vertical }] });
    o.run();
    expect(o.spots["Tall."]).toMatchObject({ top: "15%" });
    expect(o.spots["Tall."].left).toBeUndefined();
  });

  it("falls back to the usual spot when the server sent none (an older version)", () => {
    const o = overlay("vertical");
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Old.", landscape)] });
    o.run();
    expect(o.spots["Old."]).toMatchObject(landscape);
  });

  it("joining mid-song, shows only the latest of the bubbles still up, since an area is one spot", () => {
    const o = overlay("vertical");
    const up = (text: string, position: object) => ({ ...o.fact(text, position), vertical });
    o.send({ type: "facts_ready", song: o.song, facts: [up("Older.", landscape), up("Newer.", { top: "8%", left: "60%" }), { ...up("Next.", landscape), delaySeconds: 20 }] });
    o.run();
    expect(o.shown).toEqual(["Newer.", "Next."]);
  });

  it("joining mid-song, the landscape overlay still shows every bubble still up in its own spot", () => {
    const o = overlay();
    const up = (text: string, position: object) => ({ ...o.fact(text, position), vertical });
    o.send({ type: "facts_ready", song: o.song, facts: [up("Older.", landscape), up("Newer.", { top: "8%", left: "60%" })] });
    o.run();
    expect(o.shown).toEqual(["Older.", "Newer."]);
  });

  it("puts the AI's captions sent with keep in vertical spots too", () => {
    const o = overlay("vertical");
    o.send({ type: "facts_ready", song: o.song, facts: [{ ...o.fact("Data.", landscape), vertical }] });
    o.step(1);
    o.send({ type: "facts_ready", song: o.song, keep: true, facts: [{ ...o.fact("Caption.", landscape), delaySeconds: 15, vertical: { bottom: "39%" } }] });
    o.run();
    expect(o.shown).toEqual(["Data.", "Caption."]);
    expect(o.spots["Caption."]).toMatchObject({ bottom: "39%" });
  });

  it("leaves the landscape overlay where it was", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [{ ...o.fact("Wide.", landscape), vertical }] });
    o.run();
    // The landscape spot, with its left side kept clear of the right edge (issue #556)
    expect(o.spots["Wide."]).toMatchObject({ top: "8%", left: "min(33%, calc(100% - 3% - var(--bubble-max-width)))" });
  });
});

describe("a left spot at a bigger Bubble size (issue #556)", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../../frontend/obs/obs-overlay.css"), "utf8");
  /** --bubble-max-width as a share of the page height at Bubble size 1, from the stylesheet */
  const widest = Number(/--bubble-max-width: calc\(([\d.]+) \* var\(--fit-unit\) \* var\(--bf-scale\)\)/.exec(css)?.[1]);
  /** Where a bubble's left side lands on a 1920x1080 page, as the browser works out `min(left, calc(100% - 3% - widest))` */
  const leftPx = (left: number, scale: number) => Math.min(left * 1920, 0.97 * 1920 - widest * 10.8 * scale);

  it("caps a landscape left spot so a bubble at its widest ends 3% from the right edge", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Right side.", { top: "8%", left: "66%" })] });
    o.run();
    expect(o.spots["Right side."]).toMatchObject({ top: "8%", left: "min(66%, calc(100% - 3% - var(--bubble-max-width)))" });
  });

  it("leaves right-hand and vertical spots as they were", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Corner.", { top: "6%", right: "3%" })] });
    o.run();
    expect(o.spots["Corner."]).toMatchObject({ top: "6%", right: "3%" });
    expect(o.spots["Corner."].left).toBeUndefined();
    const v = overlay("vertical");
    v.send({ type: "facts_ready", song: v.song, facts: [{ ...v.fact("Tall.", { top: "8%", left: "66%" }), vertical: { top: "15%", left: "9%" } }] });
    v.run();
    expect(v.spots["Tall."]).toMatchObject({ top: "15%", left: "9%" });
  });

  it("doesn't move the 66% spot at Standard, and keeps Large, Larger and the biggest size on the page", () => {
    expect(widest).toBeGreaterThan(0);
    // Standard: 66% + 560px ends at 95%, inside the margin, so the spot stays at 66%
    expect(leftPx(0.66, 1)).toBeCloseTo(0.66 * 1920);
    // Large (1.25), Larger (1.5) and MAX_SCALE (3): the widest bubble ends 3% from the edge, and starts on the page
    for (const scale of [1.25, 1.5, 3]) {
      const left = leftPx(0.66, scale);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + widest * 10.8 * scale).toBeLessThanOrEqual(0.97 * 1920 + 0.01);
    }
  });
});

describe("taking a fact off the stream", () => {
  it("never shows a fact marked wrong before its turn", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Right."), o.fact("Wrong.")] });
    o.send({ type: "remove_fact", song: o.song, text: "Wrong." });
    o.run();
    expect(o.shown).toContain("Right.");
    expect(o.shown).not.toContain("Wrong.");
  });

  it("stays removed when the batch is sent again", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Wrong.")] });
    o.send({ type: "remove_fact", song: o.song, text: "Wrong." });
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Wrong.")] });
    o.run();
    expect(o.shown).not.toContain("Wrong.");
  });
});

describe("bubbles in one fixed spot", () => {
  const spot = { bottom: "5%", right: "3%" };

  it("replaces the bubble still showing there, so they never stack", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("First.", spot), o.fact("Second.", spot)] });
    o.step(1);
    expect(o.hidden).toEqual([]);
    o.step(1);
    expect(o.shown).toEqual(["First.", "Second."]);
    expect(o.hidden).toEqual(["First."]);
  });

  it("leaves bubbles in other spots alone", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Left.", { top: "6%", left: "3%" }), o.fact("Right.", { top: "6%", right: "3%" })] });
    o.step(2);
    expect(o.hidden).toEqual([]);
  });

  it("puts the test bubble in the spot too, replacing what's there", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Showing.", spot)] });
    o.step(1);
    o.send({ type: "test_bubble", song: { title: "BubbleFacts test", artist: "" }, facts: [o.fact("Test.", spot)] });
    expect(o.hidden).toEqual(["Showing."]);
  });

  it("still takes the right fact off when one is marked wrong", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("First.", spot), o.fact("Second.", spot), o.fact("Third.", spot)] });
    o.step(2);
    o.send({ type: "remove_fact", song: o.song, text: "Second." });
    o.send({ type: "remove_fact", song: o.song, text: "First." });
    expect(o.hidden).toEqual(["First.", "Second."]);
    o.run();
    expect(o.shown).toEqual(["First.", "Second.", "Third."]);
    // Each hides once, however many reasons it had to go
    expect(o.hidden).toEqual(["First.", "Second.", "Third."]);
  });
});

describe("more facts for the song on now (issue #256)", () => {
  const spot = { bottom: "5%", right: "3%" };

  it("keeps the bubble on screen and shows each fact once when the AI's captions follow", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Data one.", spot), o.fact("Data two.", spot)] });
    o.step(1);
    // The server sends what's still to come: the second fact from data, then the captions
    o.send({ type: "facts_ready", song: o.song, keep: true, facts: [o.fact("Data two.", spot), o.fact("Caption.", spot)] });
    expect([o.hidden, o.gone]).toEqual([[], []]);
    o.run();
    expect(o.shown).toEqual(["Data one.", "Data two.", "Caption."]);
  });

  it("drops captions that arrive after the song changed", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Data one.")] });
    o.send({ type: "new_song", song: { title: "Next Song", artist: "Someone Else" } });
    o.send({ type: "facts_ready", song: o.song, keep: true, facts: [o.fact("Late caption.")] });
    o.run();
    expect(o.shown).not.toContain("Late caption.");
  });

  it("never brings back a fact marked wrong", () => {
    const o = overlay();
    o.send({ type: "facts_ready", song: o.song, facts: [o.fact("Wrong one.")] });
    o.send({ type: "remove_fact", song: o.song, text: "Wrong one." });
    o.send({ type: "facts_ready", song: o.song, keep: true, facts: [o.fact("Wrong one."), o.fact("Caption.")] });
    o.run();
    expect(o.shown).toEqual(["Caption."]);
  });
});

/** The overlay in a stand-in OBS: what it sends and shows. `obs`: window.obsstudio, undefined outside OBS */
function inObs(obs?: { getStatus?: (cb: (s: unknown) => void) => void }) {
  const sent: unknown[] = [];
  const shown: string[] = [];
  const listeners: Record<string, Array<() => void>> = {};
  const timers: Array<() => void> = [];
  let socket: { onopen?: () => void; onclose?: () => void; onmessage?: (e: { data: string }) => void; readyState: number } = { readyState: 0 };
  const element = () => {
    const el: Record<string, unknown> = {
      classList: { add() {}, remove() {} },
      dataset: {},
      style: { setProperty() {} },
      appendChild() {},
      append(t: unknown) { if (typeof t === "string") shown.push(t); },
      addEventListener() {},
      remove() {},
      offsetWidth: 0,
    };
    return el;
  };
  class FakeSocket {
    readyState = 0;
    constructor() { socket = this as unknown as typeof socket; }
    send(data: string) { sent.push(JSON.parse(data)); }
    close() {}
  }
  vm.runInNewContext(SCRIPT, {
    location: { href: "http://absolute/x.html", protocol: "http:", hostname: "absolute", host: "absolute", search: "" },
    document: { getElementById: element, createElement: element, body: element(), head: { appendChild() {} }, documentElement: { dataset: {} }, querySelector: () => null },
    window: { innerWidth: 1920, innerHeight: 1080, obsstudio: obs, addEventListener: (name: string, fn: () => void) => (listeners[name] ??= []).push(fn) },
    WebSocket: FakeSocket,
    setTimeout: (fn: () => void) => timers.push(fn),
    clearTimeout: () => {},
    requestAnimationFrame: (fn: () => void) => fn(),
    console,
  });
  // Open, and the server's first message, as on every connection
  const open = () => { socket.readyState = 1; socket.onopen?.(); socket.onmessage?.({ data: JSON.stringify({ type: "style" }) }); };
  const fire = (name: string) => (listeners[name] ?? []).forEach((fn) => fn());
  const receive = (msg: object) => socket.onmessage?.({ data: JSON.stringify(msg) });
  const run = () => { while (timers.length) timers.shift()!(); };
  return { sent, shown, open, fire, receive, run, close: () => { socket.readyState = 3; socket.onclose?.(); } };
}

describe("OBS's streaming signal", () => {
  const status = (streaming: boolean) => ({ getStatus: (cb: (s: unknown) => void) => cb({ streaming, recording: false }) });

  it("tells the app whether OBS is streaming when it connects", () => {
    const live = inObs(status(true));
    live.open();
    expect(live.sent).toEqual([{ type: "obs_streaming", streaming: true }]);
    const offAir = inObs(status(false));
    offAir.open();
    expect(offAir.sent).toEqual([{ type: "obs_streaming", streaming: false }]);
  });

  it("passes on OBS's events as the stream starts and stops", () => {
    const page = inObs(status(false));
    page.open();
    page.fire("obsStreamingStarted");
    page.fire("obsStreamingStopped");
    expect(page.sent).toEqual([false, true, false].map((streaming) => ({ type: "obs_streaming", streaming })));
  });

  it("sends nothing outside OBS, while disconnected, or where OBS refuses the status", () => {
    const browser = inObs();
    browser.open();
    expect(browser.sent).toEqual([]);
    const refused = inObs({ getStatus: () => { throw new Error("not allowed"); } });
    expect(() => refused.open()).not.toThrow();
    expect(refused.sent).toEqual([]);
    // The events still come through
    refused.fire("obsStreamingStarted");
    expect(refused.sent).toEqual([{ type: "obs_streaming", streaming: true }]);
    // Before connecting, and after a drop, there's nowhere to send it
    const early = inObs(status(false));
    early.fire("obsStreamingStarted");
    early.open();
    early.close();
    early.fire("obsStreamingStopped");
    expect(early.sent).toEqual([{ type: "obs_streaming", streaming: false }]);
  });
});

describe("the canvas size the streamer chose (issue #544)", () => {
  it("sizes as always on a 16:9 canvas, or with no size sent", () => {
    const o = overlay();
    o.send({ type: "style", style: "classic" });
    expect(o.root.dataset.fit).toBeUndefined();
    for (const canvas of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 2560, height: 1080 }, { width: 1366, height: 768 }]) {
      o.send({ type: "style", style: "classic", canvas });
      expect(o.root.dataset.fit).toBeUndefined();
    }
  });

  it("sizes bubbles from the width on a canvas narrower than 16:9, and back again", () => {
    const o = overlay();
    for (const canvas of [{ width: 1440, height: 1080 }, { width: 1920, height: 1200 }, { width: 1080, height: 1080 }]) {
      o.send({ type: "style", style: "classic", canvas });
      expect(o.root.dataset.fit).toBe("width");
    }
    o.send({ type: "style", style: "classic" });
    expect(o.root.dataset.fit).toBeUndefined();
  });

  it("ignores a size that isn't whole pixels in range, sizing as always", () => {
    const o = overlay();
    for (const canvas of [{ width: 1440.5, height: 1080 }, { width: "1440", height: 1080 }, { width: 100, height: 100 }, "1440x1080", null]) {
      o.send({ type: "style", style: "classic", canvas });
      expect(o.root.dataset.fit).toBeUndefined();
    }
  });

  it("on the vertical overlay, uses the vertical size only, sizing text from the height on a wider shape", () => {
    const o = overlay("vertical");
    o.send({ type: "style", style: "classic", canvas: { width: 1440, height: 1080 } });
    expect(o.root.dataset.fit).toBeUndefined();
    o.send({ type: "style", style: "classic", verticalCanvas: { width: 1080, height: 1920 } });
    expect(o.root.dataset.fit).toBeUndefined();
    o.send({ type: "style", style: "classic", verticalCanvas: { width: 1080, height: 1350 } });
    expect(o.root.dataset.fit).toBe("height");
  });

  it("asks for the chosen size when the vertical overlay is in a wide source", () => {
    const notes: Array<{ textContent?: string }> = [];
    let socket: { onmessage?: (e: { data: string }) => void; onopen?: () => void } = {};
    const element = () => ({ classList: { add() {}, remove() {} }, dataset: {}, style: { setProperty() {} }, appendChild() {}, append() {}, remove() {} });
    class FakeSocket {
      constructor() { socket = this as typeof socket; }
      close() {}
    }
    vm.runInNewContext(SCRIPT, {
      location: { href: "http://absolute/x.html", protocol: "http:", hostname: "absolute", host: "absolute", search: "" },
      document: {
        getElementById: element,
        createElement: element,
        body: { appendChild: (el: { textContent?: string }) => notes.push(el) },
        head: { appendChild() {} },
        documentElement: { dataset: { layout: "vertical" } },
        querySelector: () => notes[0] ?? null,
      },
      // In OBS, in a source left landscape
      window: { innerWidth: 1920, innerHeight: 1080, addEventListener() {}, obsstudio: {} },
      WebSocket: FakeSocket,
      setTimeout: () => 0,
      clearTimeout: () => {},
      console,
    });
    expect(notes).toHaveLength(1);
    expect(notes[0].textContent).toBe("BubbleFacts Vertical: in this Browser source's properties, set Width to 1080 and Height to 1920.");
    socket.onopen?.();
    socket.onmessage?.({ data: JSON.stringify({ type: "style", style: "classic", verticalCanvas: { width: 1080, height: 1350 } }) });
    expect(notes).toHaveLength(1);
    expect(notes[0].textContent).toBe("BubbleFacts Vertical: in this Browser source's properties, set Width to 1080 and Height to 1350.");
  });
});

describe("the overlay's sizes (issue #544)", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../../frontend/obs/obs-overlay.css"), "utf8");
  /** A length in the stylesheet, worked out in pixels for a page of this size */
  const px = (expr: string, page: { width: number; height: number }) =>
    Function(`"use strict"; return (${expr.replace(/([\d.]+)v([hw])/g, (_m, n, unit) => `(${n} * ${unit === "h" ? page.height : page.width} / 100)`)});`)() as number;
  const unit = (selector: string, name: string) => new RegExp(`${selector.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")} \\{\\s*${name}: ([\\d.]+v[hw]);`).exec(css)?.[1] ?? "";

  it("gives the same pixels on 1920x1080 and 1080x1920 whichever way it sizes", () => {
    expect(px(unit(":root", "--fit-unit"), { width: 1920, height: 1080 })).toBeCloseTo(px(unit('html[data-fit="width"]', "--fit-unit"), { width: 1920, height: 1080 }));
    const tall = { width: 1080, height: 1920 };
    expect(px(unit('html[data-layout="vertical"]', "--vertical-fit-unit"), tall)).toBeCloseTo(px(unit('html[data-layout="vertical"][data-fit="height"]', "--vertical-fit-unit"), tall));
  });

  it("keeps a bubble at the rightmost left spot (66%) on a 4:3 canvas once it sizes from the width", () => {
    const page = { width: 1440, height: 1080 };
    const maxWidth = 51.85 * px(unit('html[data-fit="width"]', "--fit-unit"), page);
    expect(0.66 * page.width + maxWidth).toBeLessThanOrEqual(page.width);
    // As it was, from the height, it ran off the edge
    expect(0.66 * page.width + 51.85 * px(unit(":root", "--fit-unit"), page)).toBeGreaterThan(page.width);
    expect(css).toContain("--bubble-max-width: calc(51.85 * var(--fit-unit) * var(--bf-scale));");
  });
});
