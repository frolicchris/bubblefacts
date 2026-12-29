/* BubbleFacts desktop window; talks to the app only through window.bubbleFacts */
(function () {
  "use strict";

  const api = window.bubbleFacts;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  let state = null;
  /** The fact Wrong last marked, for the note's Undo and Report it. Kept apart from `state`,
      which the app replaces whole on every refresh (#430) */
  let lastWrong = null;
  /** What On stream now last showed, so it redraws only on change */
  let lastRecent = "";
  /** The song the "Add facts" editor was opened on */
  let songFactsTarget = null;
  let recentTimer = null;

  // --- Views ---

  const VIEW_HEADINGS = { dashboard: "#status-title", songs: "#view-songs h1", settings: "#view-settings h1", about: "#view-about h1" };
  function show(view, { focus = true } = {}) {
    for (const v of $$(".view")) v.hidden = v.id !== "view-" + view;
    for (const b of $$(".navlink")) b.setAttribute("aria-current", b.dataset.view === view ? "page" : "false");
    $("#nav").hidden = view === "setup";
    clearInterval(recentTimer);
    if (view === "dashboard") {
      refreshRecent();
      recentTimer = setInterval(refreshRecent, 4000);
    }
    if (view === "songs") {
      refreshSongs();
      recentTimer = setInterval(refreshSongs, 5000);
    }
    if (view === "settings") fillSettings();
    // A screen reader lands on the new view's heading, not a button that just disappeared
    if (focus && VIEW_HEADINGS[view]) $(VIEW_HEADINGS[view])?.focus();
  }

  // --- Your songs (#294): how many are prepared, information only ---

  /** What Your songs last showed, so an unchanged list isn't redrawn under the reader */
  let lastSongs = "";
  async function refreshSongs() {
    let r;
    try {
      r = await api.prepareStatus();
    } catch {
      r = null;
    }
    const report = window.SongsReport;
    const c = r && r.server && r.server.coverage;
    $("#songs-ready").textContent = c ? report.readyLine(c) : "BubbleFacts can't count your songs while it isn't running.";
    const requests = report.requestsLine(c);
    $("#songs-requests").textContent = requests;
    $("#songs-requests").hidden = !requests;
    const said = report.stateLine(r ? r.waiting : "server", r && r.server);
    if ($("#songs-state").textContent !== said) $("#songs-state").textContent = said;
    const none = (c && c.noFactsSongs) || [];
    const key = JSON.stringify([c && c.noFacts, none]);
    if (key === lastSongs) return;
    lastSongs = key;
    $("#songs-none").hidden = !none.length;
    $("#songs-none-count").textContent = c ? Number(c.noFacts).toLocaleString("en-US") : "0";
    const list = $("#songs-none-list");
    const items = none.map((s) => (s.artist ? `${s.title} — ${s.artist}` : s.title));
    // Most requested first; a long list is cut short
    if (c && c.noFacts > none.length) items.push(`and ${Number(c.noFacts - none.length).toLocaleString("en-US")} more`);
    list.replaceChildren(...items.map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }));
  }

  function goStep(n) {
    for (const s of $$(".step")) s.hidden = Number(s.dataset.step) !== n;
    for (const li of $$(".steps li")) {
      const k = Number(li.dataset.step);
      li.classList.toggle("current", k === n);
      li.classList.toggle("done", k < n);
      // The current step for screen readers too, not only as color
      if (k === n) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    }
    $(`.step[data-step="${n}"] h1`).focus?.();
  }

  // --- Shared buttons ---

  // The main process starts a real file drag, which OBS turns into a Browser source
  document.addEventListener("dragstart", (e) => {
    const tile = /** @type {HTMLElement | null | undefined} */ (/** @type {HTMLElement} */ (e.target).closest?.("[data-drag-overlay]"));
    if (!tile) return;
    e.preventDefault();
    api.startDrag(tile.dataset.dragOverlay === "vertical");
  });

  document.addEventListener("click", (e) => {
    const t = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (e.target).closest("button"));
    if (!t) return;
    if (t.dataset.open) api.openExternal(t.dataset.open);
    if (t.id === "open-notices") api.openNotices();
    if ("openLicense" in t.dataset) api.openExternal(state.modelLicense);
    if ("testOverlay" in t.dataset) api.testOverlay(t.dataset.testOverlay === "vertical");
    if ("copyPath" in t.dataset) {
      api.copy(t.dataset.copyPath === "vertical" ? state.verticalOverlayPath : state.overlayPath);
      flash(t, "Copied");
    }
    if ("copyCredit" in t.dataset) {
      api.copy("Song facts from Wikipedia (CC BY-SA 4.0), Wikidata and MusicBrainz, shown with BubbleFacts.");
      flash(t, "Copied");
    }
    if (t.dataset.toggleSecret) {
      const input = /** @type {HTMLInputElement} */ (document.getElementById(t.dataset.toggleSecret));
      input.type = input.type === "password" ? "text" : "password";
      t.textContent = input.type === "password" ? "Show" : "Hide";
    }
    if (t.dataset.gotoStep) goStep(Number(t.dataset.gotoStep));
    if (t.dataset.view) show(t.dataset.view);
    if (t.dataset.settingsTab) showSettingsTab(t.dataset.settingsTab);
    if (t.dataset.scrollTo) {
      revealInSettings(document.getElementById(t.dataset.scrollTo));
      document.getElementById(t.dataset.scrollTo)?.scrollIntoView({ block: "start" });
    }
    if (t.dataset.tip) showTip(t, document.getElementById(t.dataset.tip).hidden);
  });

  /** Settings shows one section at a time; the others stay in the form, so one Save covers them all */
  function showSettingsTab(name) {
    for (const p of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll("[data-settings-panel]"))) p.classList.toggle("tab-off", p.dataset.settingsPanel !== name);
    for (const b of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(".settings-tab"))) b.setAttribute("aria-current", String(b.dataset.settingsTab === name));
    // Comes back to the section last looked at: related settings are often changed more than once
    try {
      window.localStorage.setItem("settingsTab", name);
    } catch {
      // No storage: it opens on the first section
    }
  }

  /** The section last looked at, when it still exists; else the first */
  function lastSettingsTab() {
    let saved = "";
    try {
      saved = window.localStorage.getItem("settingsTab") || "";
    } catch {
      // No storage
    }
    return [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(".settings-tab"))].some((b) => b.dataset.settingsTab === saved) ? saved : "songs";
  }

  /** Opens the section a setting is in, before it is focused or scrolled to */
  function revealInSettings(el) {
    const panel = el?.closest("[data-settings-panel]");
    if (panel) showSettingsTab(panel.dataset.settingsPanel);
  }
  showSettingsTab(lastSettingsTab());

  function showTip(button, open) {
    document.getElementById(button.dataset.tip).hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  }
  // Turning Prepare on explains it, without a trip to the "?"
  document.querySelector('input[name="prepareSongs"]').addEventListener("change", (e) => {
    if (/** @type {HTMLInputElement} */ (e.target).checked) showTip(document.querySelector('[data-tip="s-prepare-hint"]'), true);
  });

  function flash(button, text) {
    const before = button.textContent;
    button.textContent = text;
    setTimeout(() => (button.textContent = before), 1500);
  }

  function setResult(el, text, kind) {
    el.textContent = text;
    el.className = "result " + (kind || "");
  }

  const onStreamElements = () => state?.settings.songSource === "streamelements";
  /** A text file another app writes the song to: nothing to sign in to */
  const onFile = () => state?.settings.songSource === "nowplaying";
  /** What's Now Playing's live connection: nothing to sign in to either */
  const onWnp = () => state?.settings.songSource === "whatsnowplaying";
  /** A preset's file needs no choosing; any other app's does */
  const fileChosen = () => state.settings.nowPlayingPreset !== "none" || !!state.settings.nowPlayingFile;
  const channelName = () => (onFile() || onWnp() ? "" : onStreamElements() ? state.settings.seChannel : state.settings.channel);
  /** The song source can start: its token saved, or its file chosen */
  const connected = () => (onWnp() || (onFile() ? fileChosen() : onStreamElements() ? state.settings.seJwtSet : state.settings.tokenSet));

  // --- Setup: step 1, connect ---

  const channelInput = $("#setup-channel");
  const tokenInput = $("#setup-token");
  const testResult = $("#setup-test-result");

  async function doSignIn(button, result) {
    if (button.dataset.running) {
      api.cancelSignIn();
      return false;
    }
    button.dataset.running = "1";
    const label = button.textContent;
    button.textContent = "Waiting for your browser... (click to cancel)";
    setResult(result, "");
    const r = await api.signIn();
    delete button.dataset.running;
    button.textContent = label;
    if (!r.ok) {
      setResult(result, r.reason, "bad");
      return false;
    }
    state = r.state;
    return true;
  }

  $("#sign-in").addEventListener("click", async (e) => {
    if (await doSignIn(e.currentTarget, $("#sign-in-result"))) toStreamStep();
  });

  $("#setup-test").addEventListener("click", async () => {
    setResult(testResult, "Checking...");
    const r = await api.testConnection(channelInput.value, tokenInput.value, "streamer");
    if (!r.ok) return setResult(testResult, r.reason, "bad");
    setResult(testResult, "✓ Connected.", "ok");
    const saved = await api.saveSettings({ songSource: "streamersonglist", channel: channelInput.value.trim(), token: tokenInput.value.trim() });
    if (saved.error) return setResult(testResult, saved.error, "bad");
    state = saved;
    toStreamStep();
  });

  function showSourceBox() {
    const source = $('input[name="setup-source"]:checked').value;
    $("#se-box").hidden = source !== "streamelements";
    $("#np-box").hidden = source !== "nowplaying";
    $("#wnp-box").hidden = source !== "whatsnowplaying";
    $("#ssl-box").hidden = source !== "streamersonglist";
  }
  for (const r of $$('input[name="setup-source"]')) r.addEventListener("change", showSourceBox);

  let setupFile = "";
  function showNowPlayingBox() {
    const preset = $('input[name="setup-np"]:checked').value;
    $("#setup-np-streamling").hidden = preset !== "streamling";
    $("#setup-np-nightbot").hidden = preset !== "nightbot";
    $("#setup-np-whatsnowplaying").hidden = preset !== "whatsnowplaying";
    $("#setup-np-virtualdj").hidden = preset !== "virtualdj";
    $("#setup-np-other").hidden = preset !== "none";
    $("#setup-np-file").textContent = setupFile || "No file chosen yet.";
  }
  for (const r of $$('input[name="setup-np"]')) r.addEventListener("change", showNowPlayingBox);
  $("#setup-np-choose").addEventListener("click", async () => {
    const r = await api.chooseNowPlayingFile();
    if (!r?.ok) return;
    setupFile = r.path;
    setResult($("#setup-np-result"), "");
    showNowPlayingBox();
  });
  $("#setup-np-connect").addEventListener("click", async () => {
    const result = $("#setup-np-result");
    const preset = $('input[name="setup-np"]:checked').value;
    if (preset === "none" && !setupFile) return setResult(result, "Choose the file first.", "bad");
    const saved = await api.saveSettings({
      songSource: "nowplaying",
      nowPlayingPreset: preset,
      ...(preset === "none" ? { nowPlayingFile: setupFile, nowPlayingFormat: $("#setup-np-format").value } : {}),
    });
    if (saved.error) return setResult(result, saved.error, "bad");
    state = saved;
    toStreamStep();
  });

  $("#setup-wnp-connect").addEventListener("click", async () => {
    const saved = await api.saveSettings({ songSource: "whatsnowplaying", wnpHost: $("#setup-wnp-host").value.trim(), wnpPort: Number($("#setup-wnp-port").value) });
    if (saved.error) return setResult($("#setup-wnp-result"), saved.error, "bad");
    state = saved;
    toStreamStep();
  });

  $("#setup-se-test").addEventListener("click", async () => {
    const result = $("#setup-se-result");
    setResult(result, "Checking...");
    const jwt = $("#setup-se-jwt").value.trim();
    if (!jwt) return setResult(result, "Paste your JWT token first.", "bad");
    const r = await api.testStreamElements($("#setup-se-channel").value, jwt);
    if (!r.ok) return setResult(result, r.reason, "bad");
    setResult(result, "✓ Connected.", "ok");
    const saved = await api.saveSettings({ songSource: "streamelements", seChannel: r.channel, seJwt: jwt });
    if (saved.error) return setResult(result, saved.error, "bad");
    state = saved;
    toStreamStep();
  });

  // --- Setup: step 2, OBS ---

  let obsConfirmed = false;

  function toStreamStep() {
    $("#connected-as").textContent = onFile()
      ? ({ streamling: "✓ Following Streamling's file.", nightbot: "✓ Following Nightbot's song file.", whatsnowplaying: "✓ Following What's Now Playing's file.", virtualdj: "✓ Following VirtualDJ's history." }[state.settings.nowPlayingPreset] ?? "✓ Following your file.")
      : onWnp() ? "✓ Following What's Now Playing."
      : onStreamElements()
        ? `✓ Connected to StreamElements${channelName() ? " as " + channelName() : ""}.`
        : state.settings.channel ? `✓ Connected to ${state.settings.channel}.` : "✓ Connected.";
    renderPaths();
    // Only a spot this question offers shows as chosen: none on a new install until the musician picks
    for (const r of $$('input[name="setup-area"]')) r.checked = r.value === state.settings.bubbleArea;
    goStep(2);
    watchForObs();
  }

  for (const radio of $$('input[name="setup-area"]')) {
    radio.addEventListener("change", async () => {
      const saved = await api.saveSettings({ bubbleArea: radio.value });
      if (saved.error) return setResult($("#setup-area-result"), saved.error, "bad");
      state = saved;
      setResult($("#setup-area-result"), "", "");
    });
  }

  const obsConnected = (s) => !!s?.health?.clients?.some((c) => /OBS\//.test(c.ua));

  /** Watch for OBS to load the overlay, then put a test bubble on stream and say so */
  async function watchForObs() {
    const box = $("#obs-check");
    if (obsConfirmed || !obsConnected(state.status)) {
      if (!obsConfirmed) {
        box.className = "check waiting";
        $(".check-icon", box).textContent = "…";
        $("#obs-check-text").textContent = state.status?.state === "running"
          ? "Waiting for OBS. As soon as you drop it in, a test bubble appears on your stream."
          : "Getting BubbleFacts ready. You can add it to OBS now.";
      }
      return;
    }
    obsConfirmed = true;
    await api.testBubble();
    box.className = "check ok";
    $(".check-icon", box).textContent = "✓";
    $("#obs-check-text").textContent = "It's on your stream! You should see a test bubble in OBS now.";
    $("#show-test-again").hidden = false;
    const next = $("#stream-next");
    next.className = "primary";
    next.textContent = "Start using BubbleFacts";
    next.focus();
  }

  $("#show-test-again").addEventListener("click", () => api.testBubble());
  // Setup ends here; originals and live learns are optional, and in Settings too
  $("#stream-next").addEventListener("click", () => finishSetup({}, $("#stream-result")));
  $("#stream-customize").addEventListener("click", toMusicStep);

  // --- Setup: step 3, your music (optional) ---

  function toMusicStep() {
    $("#setup-originals").checked = state.settings.originals;
    $("#setup-livelearns").checked = state.settings.liveLearns;
    // Live learns are StreamerSongList's: StreamElements requests are always videos, and a file has no list
    $("#setup-livelearns-row").hidden = onStreamElements() || onFile() || onWnp();
    $("#setup-myoriginals").value = state.settings.myOriginals.join("\n");
    renderSetupOriginals();
    $("#setup-originals-box").hidden = !state.settings.originals;
    goStep(3);
  }

  $("#setup-originals").addEventListener("change", (e) => ($("#setup-originals-box").hidden = !e.target.checked));

  const lines = (el) => el.value.split("\n").map((l) => l.trim()).filter(Boolean);

  // Characters in one fact, as the server allows (CUSTOM_FACT_LENGTH in settings.ts, SONG_FACT_LIMITS in song-facts.ts), so a save is never cut short
  const MAX_FACT_LENGTH = 300;
  /** A "[Song of Storms]" tag never goes on stream, so only the bubble's text counts */
  const bubbleLength = (line) => line.trim().replace(/^\[[^\]]+\]\s*/, "").length;
  /** Why a custom facts box can't be saved, by the line the musician sees, or ""; `select` highlights that line */
  function customFactsProblem(box, name, select = false) {
    const rows = box.value.split("\n");
    const long = rows.findIndex((l) => bubbleLength(l) > MAX_FACT_LENGTH);
    if (long < 0) return "";
    if (select) {
      const start = rows.slice(0, long).reduce((n, l) => n + l.length + 1, 0);
      box.focus();
      box.setSelectionRange(start, start + rows[long].length);
    }
    return `${name}: line ${long + 1} is ${bubbleLength(rows[long])} characters. Shorten it to ${MAX_FACT_LENGTH} or fewer to save.`;
  }
  /** Shown under the box as soon as a line is too long, as in the song facts editor */
  function watchCustomFacts(box, name) {
    const note = document.createElement("span");
    note.id = `${box.id}-count`;
    note.className = "hint fact-count over";
    note.setAttribute("aria-live", "polite");
    note.hidden = true;
    box.setAttribute("aria-describedby", note.id);
    box.after(note);
    const render = () => {
      note.textContent = customFactsProblem(box, name);
      note.hidden = !note.textContent;
    };
    box.addEventListener("input", render);
    return render;
  }
  const renderSetupOriginals = watchCustomFacts($("#setup-myoriginals"), "About your own compositions");

  async function finishSetup(changes, result = $("#facts-result")) {
    const saved = await api.saveSettings({ ...changes, setupComplete: true });
    if (saved.error) return setResult(result, saved.error, "bad");
    state = saved;
    show("dashboard");
    renderStatus(state.status);
    renderNotices();
  }

  $("#music-skip").addEventListener("click", () => finishSetup({}));
  $("#music-finish").addEventListener("click", () => {
    const originals = $("#setup-originals").checked;
    const problem = originals && customFactsProblem($("#setup-myoriginals"), "About your own compositions", true);
    if (problem) return setResult($("#facts-result"), problem, "bad");
    finishSetup({
      originals,
      liveLearns: $("#setup-livelearns").checked,
      myOriginals: originals ? lines($("#setup-myoriginals")) : state.settings.myOriginals,
    });
  });

  function downloadText(d) {
    if (!d) return "";
    if (d.error) return "Paused"; // the notice above says why
    if (d.phase === "checking") return "Almost ready";
    if (d.phase === "done") return "Ready";
    return `${Math.floor((d.received / d.total) * 100)}% downloaded`;
  }

  api.on("model-progress", (p) => {
    if (!state) return;
    state.modelDownload = p;
    if (p.phase === "done") Object.assign(state, { modelReady: true, modelSwitching: false });
    renderStatus(state.status);
  });

  /** The quality setting in Settings' words */
  const qualityName = (q = state.settings.aiQuality) => (q === "high" ? "Larger AI" : "Standard");
  /** Downloading the other quality while the model here keeps writing facts */
  const switchingQuality = () => state.settings.ai === "builtin" && state.modelSwitching;

  function renderPaths() {
    for (const c of $$(".overlay-path")) c.textContent = state.overlayPath;
    for (const c of $$(".vertical-overlay-path")) c.textContent = state.verticalOverlayPath;
    // The Width and Height to type in OBS: the saved canvas sizes (#544)
    const sizes = {
      width: state.settings.canvasWidth,
      height: state.settings.canvasHeight,
      "vertical-width": state.settings.verticalCanvasWidth,
      "vertical-height": state.settings.verticalCanvasHeight,
    };
    for (const c of $$("[data-canvas-size]")) if (sizes[c.dataset.canvasSize]) c.textContent = String(sizes[c.dataset.canvasSize]);
    // A preset's folder shows as Documents\..., or the real one when Documents is elsewhere (OneDrive)
    for (const c of $$("[data-np-folder]")) {
      c.dataset.usual ??= c.textContent;
      c.textContent = state.nowPlayingFolders?.[c.dataset.npFolder] || c.dataset.usual;
    }
  }

  // --- Dashboard ---

  const ICONS = { ok: "✓ ", warn: "! ", bad: "✕ ", "": "" };

  /** The sign-in scrim covers the window; what's behind it takes no keys or screen reader focus */
  function setUnlocking(on) {
    $("#unlocking").hidden = !on;
    $("#app-header").inert = !!on;
    $("#app-main").inert = !!on;
  }
  const lastLights = {};
  /** Say something through the hidden live region; cleared first, so the same words can be said again */
  function announce(message) {
    if (!message) return;
    const box = $("#announcer");
    box.textContent = "";
    window.requestAnimationFrame(() => { box.textContent = message; });
  }
  /** Status in words and a symbol, never color alone */
  function setStatusLight(id, kind, text) {
    const li = $("#" + id);
    li.className = kind;
    $("em", li).textContent = ICONS[kind] + text;
    const next = { kind, text };
    announce(window.A11y.lightAnnouncement(lastLights[id], next, $("strong", li).textContent));
    lastLights[id] = next;
  }

  const OBS_GRACE_MS = 15_000; // ms for OBS to reconnect after the server starts, before asking to add BubbleFacts
  let runningSince = 0;
  function renderStatus(status) {
    if (!state || !status) return;
    if (status.state !== "running") runningSince = 0;
    else runningSince ||= Date.now();
    const seen = {
      health: status.health,
      obs: obsConnected(status),
      obsGrace: runningSince > 0 && Date.now() - runningSince < OBS_GRACE_MS,
      downloading: state.settings.ai === "builtin" && !state.modelReady,
      rejected: !onFile() && !onWnp() && (state.signInExpired || status.health?.status === "unauthorized"),
    };
    renderLights(status, seen);
    renderBanner(status, seen);
    renderLastShared(status.health);
    if (!$("#view-setup").hidden) watchForObs();
  }

  /** Settings, Sharing: the last song the other app took, and when (#452). Not a live region: it would speak every minute */
  function renderLastShared(h) {
    const line = $("#s-share-last");
    const last = h?.lastShared;
    const text = last?.title ? `Last shared: ${last.title}, ${new Date(last.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "";
    if (line.textContent !== text) line.textContent = text;
    line.hidden = !text;
  }

  /** The three status lights: Songs, Facts and Stream */
  function renderLights(status, { health: h, obs, obsGrace, downloading, rejected }) {
    const otherClient = h && h.obsClients > 0 && !obs;
    // Songs
    if (!h) setStatusLight("light-songlist", "", "Starting");
    else if (rejected) setStatusLight("light-songlist", "bad", onStreamElements() ? "Paste a new token in Settings" : "Sign in again");
    // The list wasn't advanced (#451): a warning light is read out once, and clears by itself on the next song
    else if (h.status === "ok" && h.songStale) setStatusLight("light-songlist", "warn", "Song may have changed");
    else if (h.status === "ok" && h.lastQueueFetchAgeMs !== null) {
      setStatusLight("light-songlist", "ok", h.currentSong
        ? (onFile() ? "Following your file" : onWnp() ? "Following What's Now Playing" : onStreamElements() ? "Following your song requests" : "Following your queue")
        : (onFile() ? "Watching your file" : "Connected"));
    }
    else setStatusLight("light-songlist", "warn", "Reconnecting");
    // How songs arrive: quiet, and only while there's a source to describe
    const hearing = $("#songs-hearing");
    hearing.textContent = h && !rejected && h.listening ? h.listening : "";
    hearing.hidden = !hearing.textContent;

    // Facts
    if (downloading) setStatusLight("light-ai", state.modelDownload?.error ? "warn" : "", "Getting ready: " + (downloadText(state.modelDownload) || "starting"));
    else if (state.builtinFailed && state.settings.ai === "builtin") setStatusLight("light-ai", "bad", "Needs attention");
    else if (switchingQuality() && status.state === "running") setStatusLight("light-ai", "ok", `Ready (${qualityName()}: ${downloadText(state.modelDownload) || "starting"})`);
    else if (status.state === "running") setStatusLight("light-ai", "ok", "Ready");
    else setStatusLight("light-ai", "", "Starting");
    // How long the AI took for this song: tells why bubbles came late
    const took = $("#facts-took");
    took.textContent = h && h.factsTook ? h.factsTook : "";
    took.hidden = !took.textContent;
    // Asking the AI for less while the computer is busy with the stream (recovers by itself)
    const pace = $("#facts-pace");
    pace.textContent = h && h.pace ? h.pace : "";
    pace.hidden = !pace.textContent;

    // Stream
    if (state.paused) setStatusLight("light-obs", "warn", "Bubbles paused");
    else if (obs) setStatusLight("light-obs", "ok", "On your stream");
    else if (otherClient) setStatusLight("light-obs", "warn", "Open in a browser, not OBS");
    else if (obsGrace) setStatusLight("light-obs", "", "Connecting to OBS");
    else setStatusLight("light-obs", status.state === "running" ? "warn" : "", "Not in OBS yet");
  }

  /** The one banner at the top of the dashboard: what matters most right now (banner.js decides) */
  function renderBanner(status, { health: h, obs, obsGrace, downloading, rejected }) {
    const banner = $("#status-banner");
    const { kind, title, detail } = window.Banner.bannerFor({
      status, health: h, obs, obsGrace, rejected,
      downloading: downloading ? downloadText(state.modelDownload) || "starting" : "",
      paused: state.paused, source: state.settings.songSource, sharing: !!state.settings.shareFacts, songListDown: state.songListDown,
      twitch: { ended: state.twitch?.ended, about: state.settings.twitchAbout, connected: state.settings.twitchConnected },
      showing: nowShowing, ready: nowReady,
    });
    banner.className = "banner " + kind;
    $("#status-title").textContent = title;
    $("#status-detail").textContent = detail;
    $("#pause-toggle").textContent = state.paused ? "Resume bubbles" : "Pause bubbles";
  }

  /** Why no facts are listed: no song yet, still looking, nothing reliable, or a failure */
  function emptyText(r) {
    if (!r.song) return "Facts appear here a few seconds after a song starts.";
    if (!r.ready) return "Looking for facts about this song…";
    if (r.song.liveLearn || r.outcome === "liveLearn") return "Live learn: the banner shows. No source knew this request, so no facts.";
    if (r.outcome === "notMusic") return "This looks like a commercial or station ident, not a song, so no bubbles.";
    if (r.outcome === "factsOff") return "Facts are off for this song or its artist, and you haven't written any of your own for it.";
    if (r.outcome === "generationFailed") return "BubbleFacts couldn't write facts for this song. It tries again the next time it plays.";
    return "No reliable facts for this song, so no bubbles. That's normal: BubbleFacts stays quiet rather than guess. Everything is working.";
  }

  let nowShowing = 0, nowReady = false;

  /** One fact on the dashboard: its text, its source, Edit for your own, and Wrong */
  function factItem(f, songObj, label, current = true) {
    const li = $("#fact-item").content.firstElementChild.cloneNode(true);
    $(".fact-text", li).textContent = f.text;
    $(".fact-source", li).textContent = f.source ? `(${f.source})` : "";
    // An article's source link shows the sentence the fact was written from, and opens the article
    if (f.url) {
      $(".fact-source", li).hidden = true;
      const link = $(".fact-source-link", li);
      const evidence = $(".fact-evidence", li);
      link.hidden = false;
      link.textContent = f.source;
      link.title = "Show where this came from";
      link.setAttribute("aria-expanded", "false");
      link.addEventListener("click", () => {
        if (!evidence.hidden) {
          evidence.hidden = true;
          link.setAttribute("aria-expanded", "false");
          return;
        }
        evidence.replaceChildren(
          f.evidence ? `The article says: “${f.evidence}” ` : "BubbleFacts couldn't point to one sentence for this. Check the article. ",
          Object.assign(document.createElement("button"), { className: "link", textContent: "Open the article", onclick: () => api.openExternal(f.url) })
        );
        evidence.hidden = false;
        link.setAttribute("aria-expanded", "true");
      });
    }
    // Edit your own facts where they show, for the song on now: one song's in the editor, the rest in Settings
    const edit = $(".edit-fact", li);
    if (current && (f.source === "Your facts for this song" || f.source === "Your custom facts")) {
      edit.hidden = false;
      edit.setAttribute("aria-label", `Edit: ${f.text}`);
      edit.addEventListener("click", async () => {
        if (f.source === "Your custom facts") {
          show("settings");
          revealInSettings($("#s-myfacts"));
          $("#s-myfacts").focus();
          return;
        }
        const got = (await api.getSongFacts()) || {};
        openSongFacts(got.song, got.entry, got.off);
      });
    }
    const wrong = $(".wrong", li);
    wrong.setAttribute("aria-label", `Mark wrong: ${f.text}`);
    wrong.addEventListener("click", async () => {
      // Only On stream now takes the fact off the stream; Earlier songs marks it for next time
      // (hands are busy while playing), even when that song is playing again
      const result = await api.wrongFact(f.text, songObj, current);
      if (!result || !result.removed) {
        showWrongNote("BubbleFacts no longer has that fact, so there was nothing to mark.", null);
        return;
      }
      // The song itself goes along, so Undo can't land on whatever plays next
      lastWrong = { song: label || "", text: f.text, article: result.article, songId: songObj };
      wrongNote(result, f.text, songObj, result.live ? "Removed." : "Marked wrong.");
      li.remove();
    });
    return li;
  }

  /** "No facts for this song" or "for this artist" (#262): your own facts still show; pressed again, back on next play */
  function offButton(song, kind, on) {
    const label = kind === "song" ? "No facts for this song" : "No facts for this artist";
    const b = Object.assign(document.createElement("button"), {
      type: "button",
      className: "link",
      textContent: on ? `Facts back on for this ${kind}` : label,
    });
    b.addEventListener("click", async () => {
      const r = await api.setFactsOff(song, kind, !on);
      lastRecent = "";
      showWrongNote(
        r && r.saved
          ? !on
            ? `${label}: only your own facts show for ${kind === "song" ? `"${song.title}"` : song.artist}.`
            : `Facts are back on for ${kind === "song" ? `"${song.title}"` : song.artist} from the next time it plays.`
          : "Couldn't change that. Try again in a moment.",
        null
      );
      refreshRecent();
    });
    return b;
  }

  /** Songs that already played, with Wrong and the switches: for once your hands are free */
  function renderEarlier(earlier) {
    $("#earlier").hidden = !earlier.length;
    const box = $("#earlier-list");
    box.replaceChildren();
    for (const e of earlier) {
      const title = e.song.title + (e.song.artist && !/^unknown$/i.test(e.song.artist) ? " — " + e.song.artist : "");
      const heading = Object.assign(document.createElement("p"), { className: "now-song", textContent: title });
      const off = e.off || {};
      const switches = Object.assign(document.createElement("p"), { className: "earlier-off" });
      switches.append(offButton(e.song, "song", !!off.song), " ", offButton(e.song, "artist", !!off.artist));
      const ul = Object.assign(document.createElement("ul"), { className: "facts" });
      for (const f of e.facts) ul.appendChild(factItem(f, e.song, title, false));
      box.append(heading, switches, ul);
    }
  }

  /** Mark the fact on stream now, or say when the next bubble comes; in place, so a button being clicked doesn't move */
  function markOnStream(onStream) {
    const up = new Set((onStream && onStream.up) || []);
    for (const li of $$("#now-facts li")) {
      const live = up.has($(".fact-text", li).textContent);
      $(".fact-live", li).hidden = !live;
      li.classList.toggle("on-stream", live);
    }
    const next = onStream && onStream.nextInSeconds;
    const note = $("#now-next");
    note.hidden = !(up.size === 0 && next > 0 && $("#now-facts").children.length > 0);
    note.textContent = note.hidden ? "" : `Next bubble in about ${next} seconds`;
  }

  async function refreshRecent() {
    const r = await api.recent();
    if (nowShowing !== (r.facts || []).length || nowReady !== !!r.ready) {
      nowShowing = (r.facts || []).length;
      nowReady = !!r.ready;
      if (state) renderStatus(state.status);
    }
    const song = r.song ? r.song.title + (r.song.artist && !/^unknown$/i.test(r.song.artist) ? " — " + r.song.artist : "") : null;
    $("#now-title").textContent = state && state.paused ? "Paused: these show when you resume" : "On stream now";
    // Redraw only on change, so a list being clicked doesn't move under the pointer
    markOnStream(r.onStream);
    const drawn = JSON.stringify([song, r.ready, r.outcome, (r.facts || []).map((f) => f.text), (r.earlier || []).map((e) => [e.song.title, e.facts.length, e.off])]);
    if (drawn === lastRecent) return;
    lastRecent = drawn;
    $("#now-song").textContent = song || "Nothing playing yet";
    const list = $("#now-facts");
    list.replaceChildren();
    for (const f of r.facts || []) list.appendChild(factItem(f, r.song, song));
    renderEarlier(r.earlier || []);
    $("#now-empty").hidden = (r.facts || []).length > 0;
    $("#now-empty").textContent = emptyText(r);
    $("#song-facts-open").hidden = !$("#song-facts-form").hidden;
    // With nothing playing, the first button already asks which song
    $("#song-facts-other").hidden = !$("#song-facts-form").hidden || !r.song;
    const hasOwn = (r.facts || []).some((f) => f.source === "Your facts for this song");
    markOnStream(r.onStream);
    $("#song-facts-open").textContent = !r.song ? "Add facts for a song" : hasOwn ? "Edit your facts for this song" : "Add facts for this song";
  }

  /** The note's Edit button, for the streamer's own fact */
  let wrongEdit = null;
  function showWrongNote(text, undoable, edit = null) {
    $("#wrong-note-text").textContent = text;
    $("#wrong-undo").hidden = !undoable;
    $("#wrong-report").hidden = !lastWrong;
    wrongEdit = edit;
    $("#wrong-edit").hidden = !edit;
    $("#wrong-note").hidden = false;
  }
  $("#wrong-edit").addEventListener("click", () => wrongEdit && wrongEdit());

  /** What Wrong did: a looked-up fact's source isn't used again; the streamer's own shows until changed, with Edit */
  function wrongNote(result, text, song, start) {
    if (result.own === "song") {
      // Their own fact: no source to report, nothing to undo
      lastWrong = null;
      showWrongNote(`${start} It's one of your own facts for this song, so it shows again the next time the song plays until you change it.`, null, async () => {
        const got = (await api.getSongFacts(song)) || {};
        show("dashboard");
        openSongFacts(got.song || song, got.entry, got.off);
      });
      return;
    }
    if (result.own === "custom") {
      lastWrong = null;
      showWrongNote(`${start} It's one of your own custom facts, so it can show again until you change it in Settings.`, null, () => editCustomFact(text));
      return;
    }
    const twitch = /^Twitch About: (.+)/.exec(result.article || "");
    const what = result.structured
      ? "BubbleFacts won't use Wikidata or MusicBrainz facts for this song again."
      : twitch
        ? `BubbleFacts won't use ${twitch[1]}'s Twitch About for this song again.`
      : result.article
        ? `BubbleFacts won't use the "${result.article}" Wikipedia article for this song again.`
        : "";
    // The song's other bubbles from that source came off with it (#262)
    const rest = result.pulled > 0 ? "This song's other bubbles from that source are off too." : "";
    showWrongNote(`${start} ${what} ${rest}`.trim(), result.article);
  }

  /** Settings, at the custom fact: in Your own facts, or About your own compositions */
  function editCustomFact(text) {
    show("settings");
    const box = [$("#s-myfacts"), $("#s-myoriginals")].find((b) => !b.closest("[hidden]") && b.value.includes(text)) || $("#s-myfacts");
    box.focus();
    const at = box.value.indexOf(text);
    if (at >= 0) box.setSelectionRange(at, at + text.length);
  }

  $("#song-facts-open").addEventListener("click", async () => {
    const r = (await api.getSongFacts()) || {};
    openSongFacts(r.song, r.entry, r.off);
  });
  /** The editor's switches: from the song's entry, or `off` (the artist's from whichever of their songs has it) */
  function setOffSwitches(entry, off) {
    const e = entry || {};
    $("#sf-off-song").checked = off ? !!off.song : !!e.noFacts;
    $("#sf-off-artist").checked = off ? !!off.artist : !!e.noArtistFacts;
  }
  /** Open the editor on a song: the one on, one from the saved list, or none (the streamer names it) */
  function openSongFacts(song, entry, off) {
    // The edit belongs to this song, even if another starts before Save; with none, the streamer names one
    const e = entry || {};
    useNamedSong(!song);
    songFactsTarget = song || null;
    if (song) $("#song-facts-title").textContent = `"${song.title}"`;
    $("#sf-writers").value = (e.songwriters || []).join(", ");
    $("#sf-link").value = e.link || "";
    setFactBoxes(e.facts || []);
    setOffSwitches(entry, off);
    updateTwitchFillRow();
    $("#song-facts-result").textContent = "";
    $("#song-facts-form").hidden = false;
    $("#song-facts-open").hidden = true;
    $("#song-facts-other").hidden = true;
    $$("#sf-facts textarea").at(-1).focus();
    $("#song-facts-form").scrollIntoView({ block: "nearest" });
  }
  const MAX_FACTS = 20; // facts per song, as the server allows (SONG_FACT_LIMITS in song-facts.ts)
  /** A fact as saved: a line break inside it is a space */
  const cleanFact = (text) => text.replace(/\s+/g, " ").trim();
  /** Characters used, shown once a fact nears the limit */
  function renderFactLength(box) {
    const n = cleanFact(box.value).length;
    const count = box.nextElementSibling;
    const step = window.A11y.counterStep(count.classList.contains("over"), n, MAX_FACT_LENGTH,
      `This fact is ${n - MAX_FACT_LENGTH} characters over the limit. Shorten it to save.`);
    announce(step.announce);
    count.hidden = n < MAX_FACT_LENGTH - 60;
    count.textContent = n > MAX_FACT_LENGTH
      ? `${n} of ${MAX_FACT_LENGTH} characters. Shorten it by ${n - MAX_FACT_LENGTH} to save.`
      : `${n} of ${MAX_FACT_LENGTH} characters`;
    count.className = "hint fact-count" + (n > MAX_FACT_LENGTH ? " over" : "");
  }
  /** Add another fact stops at the most a song can have, and says so */
  function renderFactRoom() {
    const full = $$("#sf-facts textarea").length >= MAX_FACTS;
    $("#sf-add").hidden = full;
    $("#sf-facts-full").hidden = !full;
  }
  let factBoxIds = 0;
  /** One box per fact, so a long fact can wrap or take a line break and stay one fact */
  function addFactBox(text = "") {
    const n = $$("#sf-facts textarea").length + 1;
    const row = document.createElement("div");
    row.className = "fact-box";
    const box = document.createElement("textarea");
    box.rows = 2;
    box.spellcheck = true;
    box.value = text;
    box.placeholder = "Jane wrote this on stream in one night in 2024.";
    box.setAttribute("aria-label", `Fact ${n}`);
    const count = document.createElement("span");
    count.id = `sf-count-${++factBoxIds}`;
    box.setAttribute("aria-describedby", count.id);
    box.addEventListener("input", () => renderFactLength(box));
    row.append(box, count);
    $("#sf-facts").appendChild(row);
    renderFactLength(box);
    renderFactRoom();
    return box;
  }
  function setFactBoxes(facts) {
    $("#sf-facts").replaceChildren();
    for (const f of facts) addFactBox(f);
    if (facts.length < MAX_FACTS) addFactBox();
    renderFactRoom();
  }
  const factBoxes = () => $$("#sf-facts textarea").map((b) => cleanFact(b.value)).filter(Boolean);
  /** Why the facts can't be saved, numbered as the boxes are, or "" */
  function factsProblem() {
    const facts = factBoxes();
    if (facts.length > MAX_FACTS) return `A song can have up to ${MAX_FACTS} facts. Remove ${facts.length - MAX_FACTS} to save.`;
    const boxes = $$("#sf-facts textarea");
    const long = boxes.findIndex((b) => cleanFact(b.value).length > MAX_FACT_LENGTH);
    if (long < 0) return "";
    boxes[long].focus();
    return `Fact ${long + 1} is ${cleanFact(boxes[long].value).length} characters. Shorten it to ${MAX_FACT_LENGTH} or fewer to save.`;
  }
  $("#sf-add").addEventListener("click", () => addFactBox().focus());
  const sfArtist = () => (songFactsTarget ? songFactsTarget.artist || "" : $("#sf-artist").value);
  // Fill from their Twitch About: offered only for a channel the app (twitch.ts) would accept;
  // asked once typing pauses, and only the newest answer counts
  let twitchFillAsk = 0;
  let twitchFillTimer;
  async function updateTwitchFillRow() {
    const ask = ++twitchFillAsk;
    const login = state.twitch && state.twitch.available ? await api.twitchLogin(sfArtist(), $("#sf-link").value) : "";
    if (ask !== twitchFillAsk) return;
    $("#sf-twitch-row").hidden = !login;
    $("#sf-twitch-result").textContent = "";
  }
  for (const id of ["#sf-link", "#sf-artist"]) {
    $(id).addEventListener("input", () => {
      clearTimeout(twitchFillTimer);
      twitchFillTimer = setTimeout(updateTwitchFillRow, 300);
    });
  }
  $("#sf-twitch").addEventListener("click", async () => {
    if (!state.settings.twitchConnected) {
      setResult($("#sf-twitch-result"), "Connect Twitch in Settings, under You and your music, first.", "bad");
      return;
    }
    const button = $("#sf-twitch");
    button.disabled = true;
    setResult($("#sf-twitch-result"), "Asking Twitch…", "");
    const r = await api.twitchAbout(sfArtist(), $("#sf-link").value).finally(() => (button.disabled = false));
    if (r.ok) {
      if (!$("#sf-link").value.trim()) $("#sf-link").value = r.link;
      // A second click adds nothing twice
      const have = new Set(factBoxes());
      const blank = $$("#sf-facts textarea").find((b) => !b.value.trim());
      for (const f of r.facts.filter((x) => !have.has(x))) {
        const box = addFactBox(f);
        if (blank) $("#sf-facts").insertBefore(box.parentElement, blank.parentElement);
      }
    }
    setResult($("#sf-twitch-result"), r.message, r.ok ? "ok" : "bad");
  });
  // --- Song search: pick the song from the list instead of typing it exactly ---

  /** The list song picked; its ID goes with the save while both fields still match it */
  let pickedSong = null;
  let songMatches = [];
  let activeMatch = -1;
  // Asked once typing pauses; only the newest answer counts (like updateTwitchFillRow)
  let songSearchAsk = 0;
  let songSearchTimer;
  const titleInput = $("#sf-title");
  const songsList = $("#sf-songs");
  const songsStatus = $("#sf-songs-status");

  function closeSongList() {
    songSearchAsk++;
    clearTimeout(songSearchTimer);
    songMatches = [];
    activeMatch = -1;
    songsList.hidden = true;
    songsList.replaceChildren();
    titleInput.setAttribute("aria-expanded", "false");
    titleInput.removeAttribute("aria-activedescendant");
  }
  function showSongList(songs) {
    songMatches = songs;
    activeMatch = -1;
    songsList.replaceChildren(...songs.map((song, i) => {
      const li = document.createElement("li");
      li.id = `sf-song-${i}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");
      const artist = document.createElement("span");
      artist.className = "combo-artist";
      artist.textContent = song.artist ? ` ${song.artist}` : "";
      li.append(song.title, artist);
      // Keep focus in Song title, so the list doesn't close before the click lands
      li.addEventListener("mousedown", (e) => e.preventDefault());
      li.addEventListener("click", () => pickSong(song));
      return li;
    }));
    songsList.hidden = !songs.length;
    titleInput.setAttribute("aria-expanded", String(songs.length > 0));
    titleInput.removeAttribute("aria-activedescendant");
  }
  function setActiveMatch(i) {
    activeMatch = i;
    $$("li", songsList).forEach((li, k) => li.setAttribute("aria-selected", String(k === i)));
    const li = songsList.children[i];
    if (!li) return titleInput.removeAttribute("aria-activedescendant");
    titleInput.setAttribute("aria-activedescendant", li.id);
    li.scrollIntoView({ block: "nearest" });
  }
  async function searchSongList() {
    const ask = ++songSearchAsk;
    const query = titleInput.value.trim();
    const r = query ? await api.searchSongs(query) : null;
    if (ask !== songSearchAsk || document.activeElement !== titleInput) return;
    const songs = (r && r.available && r.songs) || [];
    showSongList(songs);
    songsStatus.textContent = !r || !r.available
      ? ""
      : songs.length
        ? `${songs.length} ${songs.length === 1 ? "song" : "songs"} on your list. Use the up and down arrows to pick one.`
        : "No song on your list matches. You can still type it as it appears on the request.";
  }
  async function pickSong(song) {
    pickedSong = song;
    titleInput.value = song.title;
    $("#sf-artist").value = song.artist;
    closeSongList();
    songsStatus.textContent = `Picked ${song.title}${song.artist ? " by " + song.artist : ""}.`;
    updateTwitchFillRow();
    // Facts already saved for it open with it, so a save doesn't replace them unseen
    if (factBoxes().length || $("#sf-writers").value.trim() || $("#sf-link").value.trim() || $("#sf-off-song").checked || $("#sf-off-artist").checked) return;
    // Matched as a save matches: by ID, or title and artist for facts saved before it was picked
    const saved = ((await api.getSongFacts({ title: song.title, artist: song.artist, songId: song.id })) || {}).entry;
    if (!saved || pickedSong !== song) return;
    $("#sf-writers").value = (saved.songwriters || []).join(", ");
    $("#sf-link").value = saved.link || "";
    setFactBoxes(saved.facts || []);
    setOffSwitches(saved);
    updateTwitchFillRow();
  }
  titleInput.addEventListener("input", () => {
    clearTimeout(songSearchTimer);
    songSearchTimer = setTimeout(searchSongList, 200);
  });
  titleInput.addEventListener("keydown", (e) => {
    const open = songMatches.length > 0;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return void searchSongList();
      const n = songMatches.length;
      setActiveMatch(e.key === "ArrowDown" ? (activeMatch + 1) % n : activeMatch <= 0 ? n - 1 : activeMatch - 1);
    } else if (e.key === "Enter" && open && activeMatch >= 0) {
      // Picks the song instead of saving the form
      e.preventDefault();
      pickSong(songMatches[activeMatch]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      closeSongList();
    }
  });
  titleInput.addEventListener("blur", closeSongList);

  /** Switch the editor between the song on and one the streamer names */
  function useNamedSong(named) {
    $("#sf-identity").hidden = !named;
    $("#sf-save").textContent = named ? "Save" : "Save and show";
    if (named) {
      songFactsTarget = null;
      pickedSong = null;
      closeSongList();
      $("#song-facts-title").textContent = "a song";
      // StreamElements has no song list to pick from
      $("#sf-title-hint").textContent = onFile() ? "as it appears in your file" : onWnp() ? "as it appears in What's Now Playing"
        : onStreamElements() ? "as it appears on the request" : "type a few letters to pick it from your song list";
      for (const id of ["#sf-title", "#sf-artist", "#sf-writers", "#sf-link"]) $(id).value = "";
      setFactBoxes([]);
      setOffSwitches(null);
      $("#sf-twitch-row").hidden = true;
    }
  }
  $("#song-facts-other").addEventListener("click", () => {
    openSongFacts(null);
    $("#sf-title").focus();
  });
  $("#song-facts-cancel").addEventListener("click", () => {
    $("#song-facts-form").hidden = true;
    lastRecent = "";
  });
  $("#song-facts-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const split = (s, re) => s.split(re).map((x) => x.trim()).filter(Boolean);
    const problem = factsProblem();
    if (problem) {
      $("#song-facts-result").textContent = problem;
      return;
    }
    if (!songFactsTarget) {
      const title = $("#sf-title").value.trim();
      if (!title) {
        $("#song-facts-result").textContent = "Type the song's title first.";
        return;
      }
      const artist = $("#sf-artist").value.trim();
      // A song picked from the list (and not changed since) is matched by its ID
      const picked = pickedSong && pickedSong.title === title && pickedSong.artist === artist;
      songFactsTarget = { title, artist, ...(picked ? { songId: pickedSong.id } : {}) };
    }
    const result = await api.saveSongFacts({
      song: songFactsTarget,
      songwriters: split($("#sf-writers").value, /,/),
      link: $("#sf-link").value.trim(),
      facts: factBoxes(),
      noFacts: $("#sf-off-song").checked,
      noArtistFacts: $("#sf-off-artist").checked,
    });
    if (result && result.saved) {
      $("#song-facts-form").hidden = true;
      lastRecent = "";
      showWrongNote(
        result.shown
          ? "Saved. Your facts show in a moment, and every time this song plays."
          : `Saved for "${songFactsTarget.title}". They'll show the next time it plays.`,
        null
      );
    } else {
      $("#song-facts-result").textContent = (result && result.error) || "Couldn't save. Try again in a moment.";
    }
  });
  $("#wrong-report").addEventListener("click", () => lastWrong && api.reportFact(lastWrong.song, lastWrong.text));
  $("#wrong-undo").addEventListener("click", async () => {
    if (!lastWrong || !lastWrong.article) return;
    const result = await api.unwrongFact(lastWrong.article, lastWrong.songId);
    showWrongNote(
      result && result.restored
        ? `Undone. BubbleFacts may use that source for "${lastWrong.song}" again; the fact stays off for now.`
        : "Couldn't undo that. Try again in a moment.",
      result && result.restored ? null : lastWrong.article
    );
  });
  $("#pause-toggle").addEventListener("click", () => api.setPaused(!state.paused));
  $("#test-bubble").addEventListener("click", async () => {
    const r = await api.testBubble();
    setResult($("#test-result"), r && r.overlays ? "✓ Sent to OBS." : "OBS isn't showing BubbleFacts yet. Drag the tile into OBS first.", r && r.overlays ? "ok" : "bad");
    setTimeout(() => setResult($("#test-result"), ""), 5000);
  });
  $("#show-logs").addEventListener("click", () => api.showLogs());
  $("#remove-data").addEventListener("click", () => api.removeData());
  $("#backup-show").addEventListener("click", () => api.showBackups());
  for (const [id, call] of /** @type {Array<[string, () => Promise<any>]>} */ ([["backup-save", () => api.saveBackup()], ["backup-restore", () => api.restoreBackup()]])) {
    $("#" + id).addEventListener("click", async () => {
      const r = await call();
      if (r.message) setResult($("#backup-result"), r.message, r.ok ? "ok" : "bad");
      // A restore changed the settings: show them
      if (r.ok && id === "backup-restore") { state = await api.getState(); settingsDraft.clear(); fillSettings(); }
    });
  }
  $("#look-import").addEventListener("click", async () => {
    const r = await api.importLook();
    previewLook(r.ok ? r.look : null);
    showLook();
    lookResult(r.ok ? { ok: true, message: "" } : r);
  });
  $("#look-cancel").addEventListener("click", () => { previewLook(null); showLook(); });
  // One Style list. One of the first five is a setting, kept in the hidden bubbleStyle field and saved with Save.
  // A "file:" one is a Style file: one that comes with the app is previewed like an imported one, then Use this Style.
  $("#s-style").addEventListener("change", async (e) => {
    const picked = e.target.value;
    const saved = form.elements.bubbleStyle;
    const setSaved = (value) => { saved.value = value; saved.dispatchEvent(new window.Event("change", { bubbles: true })); };
    if (picked.startsWith("file:")) {
      // No half-made change to the first five is left waiting for Save
      setSaved(state.settings.bubbleStyle);
      if (picked === styleInUse()) return previewLook(null);
      const r = await api.readyLook(picked.slice("file:".length));
      previewLook(r.ok ? r.look : null);
      if (!r.ok) showLook();
      return lookResult(r.ok ? { ok: true, message: "" } : r);
    }
    previewLook(null);
    lookResult({ ok: true, message: "" });
    setSaved(picked);
    $("#s-style-file-note").hidden = true;
    // Already the saved one: nothing for Save to do, so the Style file comes off now
    if (state.settings.styleLook && picked === state.settings.bubbleStyle) {
      lookResult(await api.removeLook());
      state = await api.getState();
      showLook();
    }
  });
  // The list, the name fields and the buttons aren't settings: keep them out of "Your changes aren't saved yet"
  for (const type of ["input", "change"]) {
    $("#s-style").addEventListener(type, (e) => e.stopPropagation());
    $("#s-look").addEventListener(type, (e) => e.stopPropagation());
  }
  const saveBox = (open) => {
    $("#s-look-save").hidden = !open;
    $("#look-save-open").setAttribute("aria-expanded", String(open));
  };
  $("#look-save-open").addEventListener("click", () => {
    const opening = $("#s-look-save").hidden;
    saveBox(opening);
    if (!opening) return;
    if (!$("#look-save-name").value) $("#look-save-name").value = state?.settings.styleLook?.name || "";
    $("#look-save-name").focus();
  });
  $("#look-save-cancel").addEventListener("click", () => { saveBox(false); $("#look-save-open").focus(); });
  $("#look-save-credit").addEventListener("change", (e) => { $("#look-save-author-box").hidden = !e.target.checked; });
  const saveLook = async () => {
    const r = await api.saveLook($("#look-save-name").value, $("#look-save-credit").checked ? $("#look-save-author").value : "");
    lookResult(r);
    if (r.ok) { saveBox(false); $("#look-save-open").focus(); }
  };
  $("#look-save").addEventListener("click", saveLook);
  // Enter in a name field saves the file, not the Settings form
  for (const id of ["look-save-name", "look-save-author"]) {
    $("#" + id).addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      saveLook();
    });
  }
  $("#look-use").addEventListener("click", async () => {
    const r = await api.useLook(lookWaiting);
    previewLook(null);
    lookResult(r);
    state = await api.getState();
    showLook();
  });
  $("#report-problem").addEventListener("click", () => api.reportProblem());
  $("#report-beta").addEventListener("click", () => api.reportBeta());
  // The same report without GitHub, to paste in Discord or an email
  for (const [id, kind] of [["copy-report", "problem"], ["copy-beta-report", "beta"]]) {
    $("#" + id).addEventListener("click", async () => {
      await api.copyReport(kind);
      setResult($("#report-result"), "Copied. Paste it in a post in #help on the Discord, or in an email. Read it first.", "ok");
      setTimeout(() => setResult($("#report-result"), ""), 8000);
    });
  }

  // Check my setup: the Songs and Stream lights as they are, then the fact server's checks of the AI and fact sources
  $("#check-setup").addEventListener("click", async () => {
    const button = $("#check-setup");
    const list = $("#setup-checks");
    const line = (name, kind, says) => {
      const li = document.createElement("li");
      li.className = kind;
      const strong = document.createElement("strong");
      strong.textContent = `${ICONS[kind] || ""}${name}: `;
      li.append(strong, says);
      return li;
    };
    const light = (id) => lastLights[id] || { kind: "", text: "Starting" };
    button.disabled = true;
    setResult($("#report-result"), "Checking your setup. This takes up to 10 seconds.");
    list.hidden = true;
    const checks = await api.checkSetup().catch(() => null); // no answer reads as the server not running
    const songs = light("light-songlist");
    const stream = light("light-obs");
    list.replaceChildren(
      line("Songs", songs.kind, songs.text + "."),
      ...(checks
        ? checks.map((c) => line(c.name, c.ok ? "ok" : "bad", c.says))
        : [line("Facts", "bad", "The fact server isn't running, so the AI and fact sources couldn't be checked. Quit and reopen BubbleFacts, then try again.")]),
      line("Stream", stream.kind, stream.text + ".")
    );
    list.hidden = false;
    const failed = [songs.kind, stream.kind].includes("bad") || !checks || checks.some((c) => !c.ok);
    setResult($("#report-result"), failed ? "Something needs attention. See below." : "Everything answered.", failed ? "bad" : "ok");
    button.disabled = false;
  });

  $("#copy-stream-facts").addEventListener("click", async () => {
    const count = await api.copyStreamFacts();
    setResult(
      $("#report-result"),
      count ? `Copied ${count === 1 ? "1 fact" : `${count} facts`} from the last stream, with their sources. Paste them anywhere.` : "No facts have gone out to the overlay yet.",
      count ? "ok" : ""
    );
    setTimeout(() => setResult($("#report-result"), ""), 8000);
  });

  // --- Notices ---

  /** What the notices last said; the box is a live region, so it's redrawn only on change */
  let lastNotices = "";

  /** Everything the dashboard should say now, as { kind, text, buttonText, onClick }, in order */
  function collectNotices() {
    const notices = [];
    const add = (kind, text, buttonText, onClick) => notices.push({ kind, text, buttonText, onClick });
    const signInNotice = (text) => !state.signInAvailable
      ? add("warn", text.replace("Sign in again", "Paste a new token in Settings"), "Open Settings", () => show("settings"))
      : add("warn", text, "Sign in", async (e) => {
      const result = document.createElement("span");
      result.className = "result";
      e.currentTarget.before(result);
      if (await doSignIn(e.currentTarget, result)) renderNotices();
    });
    if (onFile() || onWnp()) {
      // Nothing to sign in to
    } else if (onStreamElements()) {
      if (state.signInExpired) add("warn", "BubbleFacts couldn't read your saved StreamElements token. Paste it again in Settings.", "Open Settings", () => show("settings"));
      else if (state.status?.health?.status === "unauthorized") add("warn", "StreamElements didn't accept your JWT token. Paste a new one in Settings.", "Open Settings", () => show("settings"));
    }
    else if (state.signInExpired) signInNotice("Your StreamerSongList sign-in ended. Sign in again to keep facts coming.");
    else if (state.status?.health?.status === "unauthorized") signInNotice("StreamerSongList didn't accept your sign-in. Sign in again.");
    if (state.settings.ai === "ollama" && state.ollama?.pulling) add("info", `Downloading "${state.ollama.pulling}" into Ollama. This can take a few minutes the first time.`);
    if (state.settings.ai === "ollama" && state.ollama?.error) add("warn", state.ollama.error, "Try again", () => api.downloadModel());
    if (state.settings.ai === "builtin" && state.modelDownload?.error) {
      add("warn", `The AI download paused. ${state.modelDownload.error}`, "Try again", () => api.downloadModel());
    } else if (switchingQuality()) {
      const other = qualityName(state.settings.aiQuality === "high" ? "standard" : "high");
      add("info", `Downloading the ${qualityName()} AI${state.settings.aiQuality === "high" ? " (about 5 GB)" : ""}. ${other} keeps writing facts until it's ready. You can keep streaming.`);
    }
    if (state.update) {
      const v = state.update.version;
      const u = state.updating || { stage: "idle" };
      const getIt = () => api.openExternal(state.update.url);
      if (!state.update.download) add("info", `BubbleFacts ${v} is available.`, "Get it", getIt);
      else if (u.stage === "downloading") add("info", `Downloading BubbleFacts ${v}: ${Math.floor((u.progress || 0) * 100)}%. You can keep streaming.`);
      else if (u.stage === "ready") add("info", `BubbleFacts ${v} is ready. Installing closes BubbleFacts for a few seconds and reopens it, so pick a moment between songs.${state.platform === "darwin" ? " When your Mac asks for permission afterward, click Always Allow." : ""}`, "Install now", () => api.installUpdate());
      else if (u.stage === "failed") add("warn", `The update didn't work. ${u.error} You can download it from the website instead.`, "Get it", getIt);
      else add("info", `BubbleFacts ${v} is available.`, "Update now", () => api.downloadUpdate());
    }
    if (state.builtinFailed && state.settings.ai === "builtin" && state.settings.aiQuality === "high") {
      add("warn", "The Larger AI can't run on this computer, most likely because it needs more memory. For now, songs get facts from music databases and your own facts. Standard needs about half the memory.", "Use Standard", async () => {
        const saved = await api.saveSettings({ aiQuality: "standard" });
        if (saved.error) return;
        state = saved;
        renderNotices();
        fillSettings();
      });
    } else if (state.builtinFailed && state.settings.ai === "builtin") {
      add("warn", "The built-in AI can't run on this computer. For now, songs get facts from music databases and your own facts.", null);
    }
    if (state.secretsUnprotected) add("warn", "This computer has no keychain (on Linux: GNOME Keyring or KWallet), so your token is saved without real encryption. Anyone who can open your files could read it.", null);
    return notices;
  }

  function renderNotices() {
    const notices = collectNotices();
    // A redraw on every state change would make screen readers repeat them all and take focus off a button
    const said = JSON.stringify(notices.map((n) => [n.kind, n.text, n.buttonText]));
    if (said === lastNotices) return;
    lastNotices = said;
    const box = $("#notices");
    box.replaceChildren();
    for (const { kind, text, buttonText, onClick } of notices) {
      const div = document.createElement("div");
      div.className = "notice " + kind;
      const p = document.createElement("span");
      p.textContent = text;
      div.appendChild(p);
      if (buttonText) {
        const b = document.createElement("button");
        b.className = "primary";
        b.textContent = buttonText;
        b.addEventListener("click", onClick);
        div.appendChild(b);
      }
      box.appendChild(div);
    }
  }

  // --- What's new after an update ---

  /** The version whose highlights are drawn, so a state change doesn't redraw them */
  let whatsNewShown = null;
  function renderWhatsNew() {
    const w = state.whatsNew;
    const box = $("#whats-new");
    if (!w) {
      box.hidden = true;
      whatsNewShown = null;
      return;
    }
    if (whatsNewShown === w.version) return;
    whatsNewShown = w.version;
    $("#whats-new-version").textContent = w.version;
    $("#whats-new-list").replaceChildren(...w.highlights.map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }));
    box.hidden = false;
  }
  async function whatsNewDone() {
    $("#whats-new").hidden = true;
    const saved = await api.whatsNewSeen();
    state.whatsNew = saved.whatsNew;
    renderWhatsNew();
  }
  $("#whats-new-close").addEventListener("click", whatsNewDone);
  $("#whats-new-more").addEventListener("click", () => {
    api.openExternal(state.whatsNew?.url || "https://bubblefacts.frolic.org/changelog.html");
    void whatsNewDone();
  });

  // --- Settings ---

  const form = $("#settings-form");
  const renderMyFacts = watchCustomFacts($("#s-myfacts"), "Your own facts");
  const renderMyOriginals = watchCustomFacts($("#s-myoriginals"), "About your own compositions");

  /** Fields changed since the last save, by name (or id): refilling the form leaves them as typed; Save or a restore clears them */
  const settingsDraft = new Set();
  const draftKey = (el) => el.name || el.id;
  /** The Save bar's note from the first change on; a draft typed back to what's saved drops it */
  const renderDraftNote = () => {
    // A field the picked song source hides won't be saved, so it isn't a change
    const shown = [...settingsDraft].some((key) => window.SongSource.fieldShown(key, form.elements.songSource.value, form.elements.nowPlayingPreset.value));
    setResult($("#settings-result"), shown ? "Your changes aren't saved yet. Click Save to keep them." : "");
  };
  for (const type of ["input", "change"]) {
    form.addEventListener(type, (e) => {
      const key = draftKey(e.target);
      if (!key || !e.target.matches("input, textarea, select")) return;
      if (differsFromSaved(key)) settingsDraft.add(key);
      else settingsDraft.delete(key);
      renderDraftNote();
    });
  }

  /** A drafted field still differs from what's saved (an edit typed back is no draft) */
  function differsFromSaved(key) {
    const s = state.settings;
    if (key === "s-myfacts") return lines($("#s-myfacts")).join("\n") !== s.myFacts.join("\n");
    if (key === "s-myoriginals") return lines($("#s-myoriginals")).join("\n") !== s.myOriginals.join("\n");
    const el = form.elements[key];
    if (!el) return false;
    if (el.type === "checkbox") return el.checked !== !!s[key];
    if (el.type === "password") return el.value !== "";
    return String(el.value).trim() !== String(s[key] ?? "");
  }

  // --- A Style file (#402): chosen, previewed, then used; the app checks the file, the window only shows it ---
  let lookWaiting = null;

  /** The Style list's value for what's on stream: one of the first five, a Style file that comes with the app, or an imported one */
  function styleInUse() {
    const look = state?.settings.styleLook;
    if (!look) return state?.settings.bubbleStyle || "classic";
    const ready = [...$("#s-style").options].find((o) => o.value.startsWith("file:") && o.value !== "file:imported" && o.textContent.startsWith(look.name + " ("));
    return ready ? ready.value : "file:imported";
  }

  /** The Style list on what's on stream (or on a change still waiting for Save), with an imported Style's name and maker */
  function showLook() {
    const look = state?.settings.styleLook;
    const inUse = styleInUse();
    const imported = inUse === "file:imported";
    const option = $("#s-style-imported");
    option.hidden = !imported;
    option.textContent = imported ? look.name + " (imported)" : "";
    const waitingForSave = settingsDraft.has("bubbleStyle");
    // A preview keeps the list where the streamer put it
    if (!lookWaiting) $("#s-style").value = waitingForSave ? form.elements.bubbleStyle.value : inUse;
    $("#s-style-file-note").hidden = !look || waitingForSave;
    $("#s-look-current").hidden = !imported;
    $("#s-look-name").textContent = imported ? look.name : "";
    $("#s-look-by").textContent = imported && look.author ? "by " + look.author : "";
  }

  /** The sample bubble and Now Playing card in the look's values, or no preview */
  function previewLook(look) {
    lookWaiting = look;
    const sample = $("#s-look-preview .look-sample");
    sample.removeAttribute("style");
    $("#s-look-preview").hidden = !look;
    if (!look) return;
    $("#look-preview-name").textContent = look.name + (look.author ? " by " + look.author : "");
    for (const [key, value] of Object.entries(look.values)) {
      if (!/^--bf-[a-z0-9-]+$/.test(key)) continue;
      // The icon is kept as its character: CSS takes it as a string
      const css = key === "--bf-icon" ? '"' + Array.from(String(value)).map((c) => "\\" + c.codePointAt(0).toString(16) + " ").join("") + '"' : String(value);
      sample.style.setProperty(key, css);
    }
  }

  function lookResult(r) {
    const el = $("#look-result");
    el.hidden = !r.message;
    setResult(el, r.message || "", r.ok ? "ok" : "bad");
  }

  function fillSettings() {
    const s = state.settings;
    for (const key of [...settingsDraft]) if (!differsFromSaved(key)) settingsDraft.delete(key);
    for (const el of form.elements) {
      if (!el.name || el.type === "password" || settingsDraft.has(el.name)) continue;
      if (el.type === "checkbox") el.checked = !!s[el.name];
      else if (el.type === "radio") el.checked = s[el.name] === el.value;
      else el.value = s[el.name] ?? "";
    }
    if (!settingsDraft.has("s-myfacts")) $("#s-myfacts").value = s.myFacts.join("\n");
    if (!settingsDraft.has("s-myoriginals")) $("#s-myoriginals").value = s.myOriginals.join("\n");
    renderMyFacts();
    renderMyOriginals();
    $("#s-originals-box").hidden = !form.elements.originals.checked;
    $("#s-share-box").hidden = !form.elements.shareFacts.checked;
    $("#s-colors-box").hidden = !form.elements.customColors.checked;
    showLook();
    // The sizes to type in OBS follow a saved canvas size
    renderPaths();
    const signedIn = s.tokenKind === "oauth" && s.tokenSet;
    $("#s-np-file").title = s.nowPlayingFile;
    $("#s-signed-in").textContent = s.songSource === "streamelements"
      ? (s.seJwtSet ? `✓ Connected to StreamElements${s.seChannel ? " as " + s.seChannel : ""}.` : "Not connected.")
      : signedIn ? (s.channel ? `✓ Signed in as ${s.channel}.` : "✓ Signed in.") : s.tokenSet ? `Connected to ${s.channel} with a token.` : "Not connected.";
    showSettingsSource();
    $("#s-sign-in").textContent = signedIn ? "Sign in again" : "Sign in with StreamerSongList";
    $("#s-sign-in").hidden = !state.signInAvailable;
    for (const p of $$('#settings-form input[type="password"]')) if (!settingsDraft.has(draftKey(p))) p.value = "";
    $("#s-datadir").textContent = state.dataDir;
    // Someone already using an online AI or Larger AI finds them open
    $("#s-advanced").open = form.elements.ai.value !== "builtin" || form.elements.aiQuality.value === "high";
    $("#s-model-name").textContent = s.aiQuality === "high" ? "Llama 3.1 8B" : "Llama 3.2 3B";
    $("#s-model-license").textContent = s.aiQuality === "high" ? "Llama 3.1 Community License" : "Llama 3.2 Community License";
    // Other AIs are a legacy choice: shown only when the saved choice is one
    const otherAi = s.ai !== "builtin";
    $("#s-other-ai").hidden = !otherAi;
    $("#s-other-ai-keys").hidden = !otherAi;
    $("#s-quality-box").classList.toggle("indent", otherAi);
    renderQuality();
    renderAiWarning();
    renderSongFactsList();
    renderTimingHint();
    renderTwitch();
    renderWrongKey();
    renderDraftNote();
  }

  /** Installed from the Microsoft Store: it starts and updates the app, so those choices give way to one line. */
  function showStoreApp() {
    const store = state.storeApp === true;
    $("#s-login-row").hidden = store;
    $("#s-update-choices").hidden = store;
    $("#s-store-updates").hidden = !store;
  }

  /** Larger AI, with a warning (never a block) where it may struggle */
  const GB = 1024 ** 3;
  function renderQuality() {
    $("#s-quality-box").hidden = form.elements.ai.value !== "builtin";
    const reasons = [];
    // A 16 GB computer reports a little less, so the line is at 15
    if (state.totalMemory && state.totalMemory < 15 * GB) {
      reasons.push(`This computer has ${Math.round(state.totalMemory / GB)} GB of memory, and Larger AI needs 16 GB. It may run slowly or not load.`);
    }
    if (state.platform === "darwin" && state.arch !== "arm64") {
      reasons.push("This Mac has an Intel processor, so Larger AI runs without the graphics chip: several times slower, with fewer bubbles per song.");
    }
    const warning = $("#s-quality-warning");
    const warn = form.elements.aiQuality.value === "high" && reasons.length > 0;
    warning.textContent = warn ? "! " + reasons.join(" ") + " Standard is the better fit here." : "";
    warning.hidden = !warn;
  }
  for (const el of form.querySelectorAll('input[name="ai"], input[name="aiQuality"]')) el.addEventListener("change", renderQuality);

  /** Another AI warns the moment it's picked (never blocks); it claims no checks, as BubbleFacts can't vouch for that AI */
  const OTHER_AI = { groq: "Groq", anthropic: "Anthropic", ollama: "your Ollama model" };
  function renderAiWarning() {
    const who = OTHER_AI[form.elements.ai.value];
    const warning = $("#s-ai-warning");
    warning.textContent = who
      ? `! BubbleFacts doesn't control or test ${who}, so it can't vouch for its facts, and they may be wrong more often. Press Wrong on any fact that's off, and switch back any time.`
      : "";
    warning.hidden = !who;
  }
  for (const el of form.querySelectorAll('input[name="ai"]')) el.addEventListener("change", renderAiWarning);

  /** Hands-free Wrong: the keys as this computer names them, and a key another app already has */
  function renderWrongKey() {
    if (state.platform === "darwin") for (const o of $$("#s-wrongkey option[data-mac]")) o.textContent = o.dataset.mac;
    const problem = $("#s-wrongkey-problem");
    problem.textContent = state.wrongKeyProblem || "";
    problem.hidden = !state.wrongKeyProblem;
  }

  /** Connect Twitch: not connected, waiting for the code to be approved, or connected */
  function renderTwitch() {
    const t = state.twitch || {};
    $("#twitch-box").hidden = !t.available;
    const twitchOn = state.settings.twitchConnected;
    // A connection that ended by itself can be left that way: the same button, so the dashboard notice goes
    const buttons = window.Banner.twitchButtons({ connected: twitchOn, ended: t.ended });
    $("#twitch-connect").hidden = !buttons.connect;
    $("#twitch-disconnect").hidden = !buttons.disconnect;
    $("#twitch-disconnect").textContent = buttons.disconnectText;
    $("#twitch-connect").textContent = t.userCode ? "Get a new code" : "Connect Twitch";
    const status = $("#twitch-status");
    if (twitchOn) setResult(status, `✓ Connected${state.settings.twitchLogin ? " as " + state.settings.twitchLogin : ""}.`, "ok");
    else if (t.userCode) setResult(status, `On the Twitch page that just opened, check the code is ${t.userCode}, then click Authorize.`, "");
    else setResult(status, t.error || "", t.error ? "bad" : "");
  }
  $("#twitch-connect").addEventListener("click", async () => {
    state = await api.twitchConnect();
    renderTwitch();
  });
  $("#twitch-disconnect").addEventListener("click", async () => {
    state = await api.twitchDisconnect();
    renderTwitch();
  });

  // The interval runs start to start, not the gap between bubbles: say what the two numbers make
  function renderTimingHint() {
    const every = Number(form.elements.intervalSeconds.value);
    const up = Number(form.elements.durationSeconds.value);
    if (!every || !up) return void ($("#s-timing-hint").textContent = "");
    $("#s-timing-hint").textContent = up < every
      ? `One bubble at a time, with ${every - up} seconds between them.`
      : "Each bubble is still up when the next appears, so two or more show at once.";
  }
  form.elements.intervalSeconds.addEventListener("input", renderTimingHint);
  form.elements.durationSeconds.addEventListener("input", renderTimingHint);

  /** The Settings form as the changes to save */
  function readSettingsForm() {
    const changes = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.type === "checkbox") changes[el.name] = el.checked;
      else if (el.type === "radio") { if (el.checked) changes[el.name] = el.value; }
      else if (el.type === "number") changes[el.name] = Number(el.value);
      else changes[el.name] = el.value.trim();
    }
    changes.myFacts = lines($("#s-myfacts"));
    changes.myOriginals = lines($("#s-myoriginals"));
    if (changes.token) changes.tokenKind = "streamer";
    return window.SongSource.sourceChanges(changes);
  }

  /** Why the form can't be saved, or ""; also fills in what a test learns (the StreamElements channel) */
  async function settingsProblem(changes) {
    const tooLong = customFactsProblem($("#s-myfacts"), "Your own facts", true)
      || customFactsProblem($("#s-myoriginals"), "About your own compositions", true);
    if (tooLong) return tooLong;
    if (changes.ai === "groq" && !changes.groqKey && !state.settings.groqKeySet) return "Add your Groq key first.";
    if (changes.ai === "anthropic" && !changes.anthropicKey && !state.settings.anthropicKeySet) return "Add your Anthropic key first.";
    if (changes.shareFacts && !changes.shareUrl) return "Add the address to share with first, or turn sharing off.";
    if (changes.shareFacts && !changes.shareChannel) return "Add your channel name first, or turn sharing off.";
    if (changes.shareFacts && !changes.shareKey && !state.settings.shareKeySet) return "Add your API key first, or turn sharing off.";
    const switching = changes.songSource !== state.settings.songSource;
    if (changes.songSource === "nowplaying") {
      if (changes.nowPlayingPreset === "none" && !changes.nowPlayingFile) return "Choose the file your music app writes the song to first.";
    } else if (changes.songSource === "streamelements") {
      if (!changes.seJwt && !state.settings.seJwtSet) return "Paste your StreamElements JWT token first.";
      if (changes.seJwt || switching || changes.seChannel !== state.settings.seChannel) {
        setResult($("#settings-result"), "Checking your StreamElements token...");
        const r = await api.testStreamElements(changes.seChannel, changes.seJwt);
        if (!r.ok) return r.reason;
        changes.seChannel = r.channel;
      }
    } else if (changes.songSource === "streamersonglist") {
      if (switching && !changes.token && !state.settings.tokenSet) return "Sign in with StreamerSongList first, or paste a token.";
    }
    if (changes.token) {
      const r = await api.testConnection(changes.channel, changes.token, "streamer");
      if (!r.ok) return r.reason;
    }
    return "";
  }

  /** Save the changes, show the new state, and say what happened */
  async function saveSettingsForm(changes) {
    const qualityBefore = state.settings.aiQuality;
    const saved = await api.saveSettings(changes);
    if (saved.error) return setResult($("#settings-result"), saved.error, "bad");
    state = saved;
    // One of the first five Styles was picked over a Style file: the file comes off with the save
    if (state.settings.styleLook && settingsDraft.has("bubbleStyle")) {
      await api.removeLook();
      state = await api.getState();
    }
    settingsDraft.clear();
    renderNotices();
    fillSettings();
    const newQuality = state.settings.aiQuality !== qualityBefore && switchingQuality();
    setResult($("#settings-result"), newQuality
      ? `✓ Saved. The ${qualityName()} AI is downloading; the one you have keeps writing facts until it's ready.`
      // A new look changes on stream without a restart, so this doesn't claim one
      : "✓ Saved. Your changes are in use now.", "ok");
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const changes = readSettingsForm();
    const problem = await settingsProblem(changes);
    if (problem) return setResult($("#settings-result"), problem, "bad");
    await saveSettingsForm(changes);
  });

  /** Every song with its own facts, to edit or remove without waiting for it to play */
  async function renderSongFactsList() {
    const saved = (await api.listSongFacts()) || [];
    const list = $("#s-songfacts");
    list.replaceChildren();
    $("#s-songfacts-empty").hidden = saved.length > 0;
    for (const entry of saved) {
      const song = { title: entry.title, artist: entry.artist, ...(entry.songId ? { songId: entry.songId } : {}), ...(entry.videoId ? { videoId: entry.videoId } : {}) };
      const li = document.createElement("li");
      const name = document.createElement("span");
      const count = (entry.facts || []).length;
      const off = [entry.noFacts ? "no facts for this song" : "", entry.noArtistFacts ? "no facts for this artist" : ""].filter(Boolean);
      name.textContent = `${entry.title}${entry.artist ? " — " + entry.artist : ""} (${[`${count} ${count === 1 ? "fact" : "facts"}`, ...off].join(", ")})`;
      const button = (text, onClick) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "link";
        b.textContent = text;
        b.addEventListener("click", onClick);
        return b;
      };
      li.append(
        name, " ",
        button("Edit", async () => {
          // The artist's switch may be saved with another of their songs
          const got = await api.getSongFacts(song);
          show("dashboard");
          openSongFacts(song, entry, got && got.off);
        }),
        " ",
        button("Remove", async () => {
          const r = await api.saveSongFacts({ song, songwriters: [], link: "", facts: [] });
          if (r && r.saved) renderSongFactsList();
          else setResult($("#settings-result"), "Couldn't remove it. Connect your songs first, then try again.", "bad");
        })
      );
      list.appendChild(li);
    }
  }

  form.elements.originals.addEventListener("change", (e) => ($("#s-originals-box").hidden = !e.target.checked));
  form.elements.shareFacts.addEventListener("change", (e) => ($("#s-share-box").hidden = !e.target.checked));
  form.elements.customColors.addEventListener("change", (e) => ($("#s-colors-box").hidden = !e.target.checked));
  $("#s-share-test").addEventListener("click", async () => {
    const result = $("#s-share-result");
    setResult(result, "Checking...");
    const r = await api.testSharing(form.elements.shareUrl.value, form.elements.shareChannel.value, form.elements.shareKey.value);
    setResult(result, r.ok ? "✓ Connected." : r.reason, r.ok ? "ok" : "bad");
  });

  $("#s-ai-licia").addEventListener("click", async (e) => {
    const button = e.currentTarget;
    // Not disabled, which would drop keyboard focus
    if (button.dataset.running) return;
    button.dataset.running = "1";
    const result = $("#s-ai-licia-result");
    setResult(result, "Waiting for you to choose Allow in ai_licia's window...");
    const r = await api.connectAiLicia().catch(() => ({ ok: false, message: "BubbleFacts couldn't ask ai_licia. Quit and reopen BubbleFacts, then try again." }));
    delete button.dataset.running;
    if (r.state) {
      // Saved already: these fields show it; other edits stay as typed
      state = r.state;
      for (const name of ["shareFacts", "shareUrl", "shareChannel", "shareKey"]) settingsDraft.delete(name);
      renderNotices();
      fillSettings();
      renderDraftNote();
    }
    setResult(result, r.ok ? `✓ ${r.message}` : r.message, r.ok ? "ok" : "bad");
  });

  function showSettingsSource() {
    const source = form.elements.songSource.value;
    const se = source === "streamelements";
    const file = source === "nowplaying";
    const wnp = source === "whatsnowplaying";
    $("#s-se-box").hidden = !se;
    $("#s-ssl-box").hidden = se || file || wnp;
    $("#s-np-box").hidden = !file;
    $("#s-wnp-box").hidden = !wnp;
    $("#s-np-other").hidden = form.elements.nowPlayingPreset.value !== "none";
    // A card's file shows only on the picked card
    for (const c of $$("[data-np-card]")) c.hidden = c.dataset.npCard !== form.elements.nowPlayingPreset.value;
    $("#s-livelearns-row").hidden = se || file || wnp;
    // The saved connection's line describes only its own source; a file's choices say it themselves
    $("#s-signed-in").hidden = file || wnp || source !== state.settings.songSource;
  }
  for (const r of form.elements.songSource) r.addEventListener("change", showSettingsSource);
  for (const r of form.elements.nowPlayingPreset) r.addEventListener("change", showSettingsSource);

  $("#s-np-choose").addEventListener("click", async () => {
    const r = await api.chooseNowPlayingFile();
    if (!r?.ok) return;
    const field = $("#s-np-file");
    field.value = r.path;
    field.title = r.path;
    // Counts as an unsaved edit, like typing
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
  });

  $("#s-sign-in").addEventListener("click", async (e) => {
    if (await doSignIn(e.currentTarget, $("#settings-result"))) {
      renderNotices();
      fillSettings();
      setResult($("#settings-result"), "✓ Signed in.", "ok");
    }
  });

  // --- Start ---

  api.on("status", (status) => {
    if (!state) return;
    const rejected = (s) => s?.health?.status === "unauthorized";
    const changed = rejected(state.status) !== rejected(status);
    state.status = status;
    renderStatus(status);
    if (changed) renderNotices();
  });
  // "About BubbleFacts" in the tray menu
  api.on("show-view", (view) => show(view));
  // Hands-free Wrong (foot pedal, Stream Deck): the usual note, with Undo
  api.on("wrong-key", (r) => {
    if (!state || !r) return;
    if (!r.removed) {
      const why = {
        paused: "Bubbles are paused, so nothing was on stream to mark.",
        "no-song": "No song is playing, so nothing was marked.",
        "not-ready": "This song's facts aren't ready yet, so nothing was marked.",
        "no-facts": "This song has no bubbles, so nothing was marked.",
        "none-shown": "No bubble has shown yet for this song, so nothing was marked.",
        "already-marked": "The last bubble is already marked, so nothing more was marked.",
      };
      // Report and Undo belong to a marked fact, and this press marked none
      lastWrong = null;
      showWrongNote(`Hands-free Wrong: ${why[r.reason] || "BubbleFacts isn't running right now, so nothing was marked."}`, null);
      return;
    }
    const label = r.song.title + (r.song.artist && !/^unknown$/i.test(r.song.artist) ? " — " + r.song.artist : "");
    lastWrong = { song: label, text: r.text, article: r.article, songId: r.song };
    wrongNote(r, r.text, r.song, `Removed with hands-free Wrong: “${r.text}”`);
    lastRecent = "";
    void refreshRecent();
  });
  api.on("state", (s) => {
    state = s;
    if (!$("#view-settings").hidden) {
      renderTwitch();
      renderWrongKey();
    }
    setUnlocking(s.unlocking);
    renderNotices();
    renderWhatsNew();
    renderStatus(s.status);
  });

  (async () => {
    state = await api.getState();
    if (state.unlocking) {
      setUnlocking(true);
      // Painted first: the app stops answering while the Mac's prompt is up
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => api.unlockReady()));
    }
    showStoreApp();
    // With the build ("2.0.0-beta.12 test build (c4ee826)"), so testers can tell builds apart
    $("#about-version").textContent = state.versionLabel;
    $("#about-page-version").textContent = `Version ${state.versionLabel}`;
    $("#about-store-updates").hidden = state.storeApp !== true;
    $("#report-beta").hidden = $("#copy-beta-report").hidden = !(/-(beta|rc)\./.test(state.version) || state.testBuild);
    renderNotices();
    renderWhatsNew();
    renderPaths();
    if (state.settings.setupComplete) {
      show("dashboard", { focus: false });
      renderStatus(state.status);
    } else {
      show("setup");
      channelInput.value = state.settings.channel || "";
      // Without sign-in, the token form is the way in
      $("#signin-box").hidden = !state.signInAvailable;
      $("#token-box").open = !state.signInAvailable;
      if (!state.signInAvailable) $("#token-summary").textContent = "Connect with a token";
      $("#setup-se-channel").value = state.settings.seChannel || "";
      if (onStreamElements()) $('input[name="setup-source"][value="streamelements"]').checked = true;
      if (onFile()) $('input[name="setup-source"][value="nowplaying"]').checked = true;
      if (onWnp()) $('input[name="setup-source"][value="whatsnowplaying"]').checked = true;
      $("#setup-wnp-host").value = state.settings.wnpHost;
      $("#setup-wnp-port").value = state.settings.wnpPort;
      setupFile = state.settings.nowPlayingFile;
      $(`input[name="setup-np"][value="${state.settings.nowPlayingPreset}"]`).checked = true;
      $("#setup-np-format").value = state.settings.nowPlayingFormat;
      showNowPlayingBox();
      showSourceBox();
      if (connected()) toStreamStep();
      else goStep(1);
    }
  })();
})();
