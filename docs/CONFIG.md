# Settings

Every setting lives in the `.env` file in the overlay folder, one per line:

```env
SETTING_NAME=value
```

Anything after a `#` is a note to yourself and is ignored. After changing a
setting, stop the overlay (Ctrl-C in its window) and start it again.

**Most people only need two settings:** `SSL_STREAMER_NAME` and
`SSL_ACCESS_TOKEN`. Everything else has a default that works. If your song
requests come through StreamElements instead, see
[Your StreamElements account](#your-streamelements-account). A DJ using What's
Now Playing? See [What's Now Playing](#whats-now-playing). To follow a text
file your music app writes, such as Streamling's, Nightbot's or What's Now Playing's, see
[A now playing file](#a-now-playing-file).

If a setting has a typo or an impossible value (a word where a number belongs,
or a number that's out of range), the overlay refuses to start and tells you
which one. Names and web addresses are used as written, so double-check those.

---

## Your StreamerSongList account

`SSL` in these names is short for StreamerSongList.

| Setting | Default | What it does |
|---|---|---|
| `SSL_STREAMER_NAME` | *required* | Your channel name on streamersonglist.com. |
| `SSL_ACCESS_TOKEN` | *required* | Lets the overlay read your queue. Create one under **Settings → Access**. Keep it private. |
| `SSL_TOKEN_KIND` | `streamer` | Only change this if you use a different kind of token: `user` for one from **Profile → API Access** (it covers every channel you manage), or `bearer` for an OAuth token. |
| `SSL_PLATFORM` | `twitch` | The platform your channel is on, as StreamerSongList names it (`twitch` for Twitch). |
| `SSL_POLL_INTERVAL_MS` | `15000` | How often, in milliseconds, the overlay double-checks your queue in case it missed a change. Between 2000 and 300000. |
| `SSL_REQUEST_TIMEOUT_MS` | `5000` | How long to wait for StreamerSongList before giving up on one check. |
| `SSL_ENV`, `SSL_API_BASE`, `SSL_EVENTS_URL` | *production* | For testing against StreamerSongList's test servers. Leave them out. |

---

## Your StreamElements account

Use these instead of the StreamerSongList settings if viewers request songs
through StreamElements' song request player (Media Request). You then don't
need `SSL_STREAMER_NAME` or `SSL_ACCESS_TOKEN`.

To find your JWT token:

1. Open your StreamElements dashboard.
2. Open **Account**, then **Channels**.
3. Click **Show secrets** and copy the **JWT token**. It works like a password, so keep it off your stream.

| Setting | Default | What it does |
|---|---|---|
| `SONG_SOURCE` | `streamersonglist` | Where song requests come from: `streamersonglist` or `streamelements` (or `whatsnowplaying`, see [What's Now Playing](#whats-now-playing), or `nowplaying`, see [A now playing file](#a-now-playing-file)). |
| `SE_CHANNEL` | the token's channel | Your StreamElements channel name (optional: the token already says which channel). BubbleFacts also uses it as your name, for spotting your own compositions. |
| `SE_JWT` | *required with StreamElements* | Lets the overlay see what your song request player is playing. Keep it private. |
| `SE_POLL_INTERVAL_MS` | `15000` | How often, in milliseconds, the overlay double-checks the player in case it missed a change. Between 5000 and 300000. |
| `SE_REQUEST_TIMEOUT_MS` | `5000` | How long to wait for StreamElements before giving up on one check. |
| `SE_API_BASE`, `SE_EVENTS_URL` | *StreamElements' own* | For testing against other StreamElements servers. Leave them out. |
| `YOUTUBE_API_KEY` | *none* | Optional. A YouTube Data API key from Google. With it, for YouTube's auto-generated uploads (channels ending in "- Topic") only, the video ID is sent to Google and the exact artist and song are read from the video's description instead of guessed from its title. Each lookup uses 1 unit of the key's daily quota. Restrict the key to the YouTube Data API, and keep it private. |

Good to know:

- Facts only appear while the player is playing. When it's paused, the current song stays, and resuming carries on as normal; when nothing is playing, the overlay clears.
- If StreamElements says a song is playing but the overlay can't see which one for 30 seconds, it reports the connection as degraded (the desktop app shows "Reconnecting to StreamElements" and, if it lasts, restarts the server).
- StreamElements only knows each request's YouTube title, such as "Artist - Song (Official Video)". BubbleFacts reads the song and artist out of it, so a clearly titled video gets better facts than "my fav song!!".
- There are no live learns with StreamElements, so `LIVE_LEARNS` does nothing. Your notes about your own compositions show only when a request's artist is your channel name or `STREAMER_DISPLAY_NAME`. A tag alone isn't enough, so a friend's piece never gets them.

---

## What's Now Playing

[What's Now Playing](https://whatsnowplaying.github.io) is a free app DJs use
to read the track from their DJ software. Version 4 and newer can tell
BubbleFacts about each track the moment it announces it, with no file in
between. Set `SONG_SOURCE=whatsnowplaying`. The rest is only for another
computer or a changed port:

| Setting | Default | What it does |
|---|---|---|
| `WNP_HOST` | `127.0.0.1` | The computer What's Now Playing runs on: its name or address alone, like `192.168.1.20`. The default is this computer. |
| `WNP_PORT` | `8899` | The port of its web server, under **Output & Display**, then **Web Server** in its settings. Between 1 and 65535. |

Good to know:

- Its web server has to be on. It is unless you turned it off, or first set it up with version 4.0.
- Is it on another computer? Both have to be on the same network, and that computer's firewall has to let the port through.
- When What's Now Playing closes, the song stays for a minute, then the overlay clears. BubbleFacts keeps trying and carries on when it's back.
- What's Now Playing says nothing when the music stops, so the last song stays until the next one or `STALE_SONG_MINUTES`.
- With version 5, a track more than 15 minutes old when BubbleFacts connects counts as no song, so last night's track never comes back.
- There are no live learns, and who asked for a song isn't shown.
- Older versions, or prefer the text file? The `whatsnowplaying` preset below still works.

---

## A now playing file

Some apps write the song playing now into a text file, one line, for OBS to
show. BubbleFacts can follow that file instead of a request queue. Set
`SONG_SOURCE=nowplaying` and these:

| Setting | Default | What it does |
|---|---|---|
| `NOW_PLAYING_FILE` | *required with a now playing file* | The text file to follow. A full path, or with a preset just the file's name. |
| `NOW_PLAYING_FORMAT` | `artist-title` (`youtube-title` with the Streamling or Nightbot preset, `tracklist` with VirtualDJ's) | How the line reads: `artist-title` for "Artist - Title", `title` for the title alone, `youtube-title` for a YouTube video's title such as "Artist - Song (Official Video)", or `tracklist` for a growing list whose last line is the song, like VirtualDJ's "21:05 : Artist - Title". |
| `NOW_PLAYING_PRESET` | *none* | `streamling` reads Streamling's `Documents\streamling\livetext\nowplaying-minimal.txt` (Windows); `nightbot` reads the newest `.txt` in `Documents/Nightbot` (Windows and Mac). Both read the line as a YouTube title. `whatsnowplaying` reads What's Now Playing's `Documents/WhatsNowPlaying/now-playing.txt` (Windows, Mac and Linux) as "Artist - Title". `virtualdj` reads the last song in VirtualDJ's `Documents/VirtualDJ/History/tracklist.txt` (Windows and Mac), or `%LOCALAPPDATA%\VirtualDJ\History\tracklist.txt` on newer Windows installs. Either way `NOW_PLAYING_FILE` can stay empty. If your Documents folder lives in OneDrive, the preset looks there when the usual `Documents` folder doesn't have the app's folder. |

Good to know:

- An empty or missing file means no song, and the overlay clears.
- A file that hasn't changed for 15 minutes counts as no song too, so last night's song never comes back when you start streaming.
- The file says nothing about who asked or how long the song is, so facts built from those don't appear. Neither do live learns.
- The line is read every 2 seconds. A new song shows once two checks in a row agree, so expect about 2 to 4 seconds.
- The `whatsnowplaying` preset expects What's Now Playing's own settings: its usual file name, and its usual Text Template (`basic-plain.txt`), which writes "Artist - Title". If you changed either, leave the preset out and set `NOW_PLAYING_FILE` and `NOW_PLAYING_FORMAT` yourself.
- The `virtualdj` preset reads VirtualDJ's history, as it comes: one "21:05 : Artist - Title" line per song. VirtualDJ adds a song once it has played for its `historyDelay` (45 seconds unless changed), so facts start then. Lower `historyDelay` in VirtualDJ's Options for sooner bubbles. If you changed `tracklistFormat`, keep each song on its own line as "Artist - Title".
- Nightbot's file is written by its desktop app, so the app has to be running while you play. Nightbot's own docs don't name the file or its line, so BubbleFacts takes the newest `.txt` in the folder and drops a trailing "requested by ..." or "added by ...".
- A line with a title and no artist (a YouTube title like "Song - Official Music Video") gets an artist only when MusicBrainz knows exactly one artist with a recording of that title. Common titles stay without one. Such a song shows basic facts from the databases, no AI captions.

---

## You and your music

| Setting | Default | What it does |
|---|---|---|
| `STREAMER_DISPLAY_NAME` | your channel name | Your name in play-count facts ("Jane has played this 3 times") and for spotting your own compositions. Never sent to the AI. |
| `TOPIC` | `video-game,classical,film,pop,general` | Which topic packs (files of facts in `topics/`) to use when a song has no Wikipedia article, separated by commas. The default uses the example packs; list your own pack's name to use it, or set it to nothing (`TOPIC=`) for no custom facts, so a song without an article gets no bubbles. The desktop app never uses the example packs, only the facts you type in its Settings. Keep `general`, or your own pack with originals lines, if you play your own compositions. They take turns, and one shown in the last hour waits, so five or more keep the bubbles full. The overlay only reads these files. |
| `ORIGINALS` | `on` | `on` if you play your own compositions: songs tagged "Originals" in StreamerSongList, or with you as the artist, get facts from your song list instead of a lookup. `off` looks them up like any other song. |
| `NOW_PLAYING` | `on` | `off` hides the Now Playing bubble on a song change, for when your own overlay already shows the song. |
| `CREDIT_BUBBLE` | `on` | The credit bubble: "Facts from Wikipedia (CC BY-SA 4.0), Wikidata and MusicBrainz, retold by AI. Spot a mistake? Let the streamer know. · BubbleFacts" With `on`, it shows once before the first song's facts of each stream, then with about every 5th song that has facts, for viewers who join later. With `off`, it doesn't repeat, but still shows when your stream goes live in OBS, and again after 20 minutes without facts. OBS tells the overlay when the stream starts; if that signal doesn't come (outside OBS, say), it shows before the first song's facts instead. With `AI_PROVIDER=none` it leaves out "retold by AI". When Ollama, Groq (or another OpenAI-style service) or Anthropic writes the facts, it reads instead: "Some facts are adapted from Wikipedia (CC BY-SA 4.0) by an AI the streamer chose. Not verified by BubbleFacts; may be wrong. bubblefacts.frolic.org/credits.html" That page has the full disclaimer. A new stream starts when OBS starts streaming, or after 20 minutes with no facts sent to OBS, whether or not BubbleFacts restarted in between. It is never shown for a song with no facts, and your song's facts start right after it. A restart in the middle of a stream carries on with the count. |
| `LIVE_LEARN_BANNER` | `on` | `off` hides the LIVE LEARN bubble that stays up during a live learn. |
| `LIVE_LEARNS` | `on` | `on` shows a LIVE LEARN banner for off-list requests; facts show only when a source knows the song. `off` treats them like any other song. |

The example packs are `video-game`, `classical`, `film`, `pop`, `piano` and
`general`. **They're only a few examples, and they aren't maintained.** Fill
in your own facts for the music you play: copy one to start your own pack.

---

## The AI model

The overlay chooses automatically: Anthropic if you've set
`ANTHROPIC_API_KEY`, the OpenAI-style option (Groq and others) if you've set
`OPENAI_API_KEY`, otherwise Ollama on your own computer.

With any of these, the credit bubble tells viewers some facts are adapted by an
AI you chose, aren't verified by BubbleFacts and may be wrong, at least once each
stream (see `CREDIT_BUBBLE`).

| Setting | Default | What it does |
|---|---|---|
| `AI_PROVIDER` | *automatic* | Force a choice: `ollama`, `openai` or `anthropic`. `none` uses no AI: songs get Wikidata, MusicBrainz and custom facts only. (`builtin` is the desktop app's.) |
| `TEMPERATURE` | `0` | How freely the AI writes, from 0 to 2. Keep it at or near 0: its job is to rephrase an article faithfully, and higher values make it wander. |

### Ollama (on your own computer)

| Setting | Default | What it does |
|---|---|---|
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Where Ollama is running. |
| `OLLAMA_FALLBACK_URL` | *none* | A second computer running Ollama, tried if the first fails. |
| `OLLAMA_MODEL` | `llama3.2` | Which model to use. Download it first with `ollama pull`. |
| `OLLAMA_TIMEOUT_MS` | `90000` | How long to wait for an answer. Raise it for a slow computer; a computer that's turned off fails right away regardless. |
| `OLLAMA_KEEP_ALIVE` | `4h` | How long Ollama keeps the model loaded between songs. Its own default of five minutes is shorter than the gap between most songs, which would make every song wait for the model to reload. |

### Groq, OpenRouter, Gemini and similar services

These all use the same "OpenAI-compatible" connection. Groq is set up by default. BubbleFacts sends a short system message with every request, so choose a model that accepts one: Gemma models through Gemini's API, for example, don't.

| Setting | Default | What it does |
|---|---|---|
| `OPENAI_API_KEY` | *none* | Your key from the service. Setting it switches the overlay to this option. |
| `OPENAI_BASE_URL` | Groq | The service's address. OpenRouter: `https://openrouter.ai/api/v1`. Gemini: `https://generativelanguage.googleapis.com/v1beta/openai`. |
| `OPENAI_MODEL` | `openai/gpt-oss-20b` | The model name as your service lists it. The default is free on Groq, within its [daily limits](https://console.groq.com/docs/rate-limits). On Groq, if a model you set is retired, BubbleFacts switches to the default for that song. |
| `OPENAI_TIMEOUT_MS` | `30000` | How long to wait for an answer. |

### Anthropic Claude

| Setting | Default | What it does |
|---|---|---|
| `ANTHROPIC_API_KEY` | *none* | Your key from [platform.claude.com](https://platform.claude.com/settings/keys). Setting it switches the overlay to Claude. |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5` | Which Claude model to use. |
| `ANTHROPIC_TIMEOUT_MS` | `30000` | How long to wait for an answer. A failed or overloaded answer is tried once more. |

---

## Fact checking

| Setting | Default | What it does |
|---|---|---|
| `PROMPT_STYLE` | *unset* | How the AI's instructions are laid out. The default is CROSS (Context, Role, Objective, Source, Scope). `rules` switches to the older numbered rule list. In trials of 72 songs each, CROSS gave about three times as many chart and award facts and broke fewer rules; a few more of its captions were screened out, so one extra is requested. |
| `CITE_SENTENCES` | `off` | `on` numbers the article's sentences and has the AI name the one each caption retells, so screening checks the caption against that sentence. Off by default: small models miscount the numbers, and true captions get dropped. |
| `FACT_VERIFICATION` | `on` | `on` looks up each song on Wikipedia, has the AI write only from that article, and drops any caption the article doesn't support. With no article, it looks the song up on Wikidata, then MusicBrainz, and fills fixed sentences from their data, with no AI. `off` looks nothing up and the AI writes nothing: only your own facts, your song list's facts and your topic pack's facts show. The AI never writes facts without an article to write from. Basic facts from data can go out first, before the AI's captions, when the article is about the artist or game or is surely the song's own. |
| `MB_LINK` | `on` | When Wikipedia search finds no article for a song, `on` asks MusicBrainz for the recording and follows its own link (through Wikidata) to the song's or the artist's English Wikipedia article. The page must still be about that song or performer. `off` skips this step. |
| `ABSTAIN` | `on` | When BubbleFacts isn't sure the article is about the song playing (a series' article for one game's track, a film named like the band, the artist's article found after dropping a note, or a page Wikipedia's own summary calls a disambiguation page or a film), `on` skips the AI's captions for that song and shows only facts from Wikidata or MusicBrainz and your own facts. `off` writes captions from that article anyway. |
| `MATCH` | `scored` | How BubbleFacts tells whether the article is about the song playing (issue #172). `scored` (the default) scores each song's article: a song whose article may be about another work or version gets only who wrote it, and a fact about a sister work (a sequel, a remake) or a year other than the one in the title is left out. It can only hold facts back, never add them. `rules` uses only the checks above, as 2.2.0-beta.3 and earlier did. `shadow` uses the rules and writes the score to the log, with no change to the facts. |
| `SOURCE_RISK` | `on` | `on` holds back the AI's captions that retell a risky sentence (someone's words or view, a long sentence, one the caption shortened a lot or lost a "usually" or "about" from), unless the song would show fewer than three bubbles, then shows the most interesting first, at most four. `off` shows the captions their sentences support best, in the order written, up to `FACTS_PER_SONG`. |
| `CLASSICAL_LOOKUP` | `on` | For a classical piece ("Moonlight Sonata", "Nocturne Op. 9 No. 2", "Clair de Lune" by its composer or by a pianist), `on` finds the work on Wikidata by its composer, catalog number or nickname and reads its own Wikipedia article, or the article of the larger work it belongs to ("Clair de Lune" is in "Suite bergamasque"). A film, a show or someone else's piece never stands in for it. `off` looks classical pieces up like any other song. |
| `GROUNDING_TIMEOUT_MS` | `5000` | How long to wait for a Wikipedia search. |
| `GROUNDING_EXTRACT_TIMEOUT_MS` | `15000` | How long to wait for the article itself, which can be large. |
| `WIKIPEDIA_CONTACT` | this project's page | Wikipedia asks programs that use it to leave a contact. Set it to your channel or your copy of the project. |

The content standard has no setting. Captions and facts from data are filtered to leave out
what isn't family-friendly or about the music (scandals, crime, threats,
private life) or labels who a person is, and an article edited in the last 72
hours is read as it was before. See
[the content standard](ARCHITECTURE.md#the-content-standard).

---

## Bubbles on screen

| Setting | Default | What it does |
|---|---|---|
| `FACTS_PER_SONG` | `5` | How many bubbles per song, from 1 to 12. With `SOURCE_RISK=on` (the default), facts from Wikipedia, Wikidata or MusicBrainz stop at four. Songs with short articles may get fewer. |
| `FACT_INTERVAL_SECONDS` | `15` | A new bubble every this many seconds, counted from one bubble's start to the next. From 3 to 300. |
| `STALE_SONG_MINUTES` | `10` | Minutes one song may stay on your song list before BubbleFacts takes it as over: its bubbles stop, and an app you share with is told the song may have changed. Both start again with the next song, or when you resume paused bubbles; time paused doesn't count. From 5 to 60; any other value means 10. A track whose length is known (StreamElements) gets at least twice its length plus 2 minutes. In the app: **Settings**, **Bubbles**, **Take a song as over after (minutes)**. |
| `FACT_DURATION_SECONDS` | `8` | Seconds each bubble stays up, from 2 to 120. Shorter than `FACT_INTERVAL_SECONDS` shows one at a time; longer, and they overlap. |

`BUBBLE_AREA` (`anywhere`, `top`, `bottom`, `left` or `right`; default
`anywhere`) keeps bubbles to one part of the screen. To put every bubble in
the same spot, use `top-left`, `top-center`, `top-right`, `bottom-left`,
`bottom-center` or `bottom-right`: a new bubble replaces the one showing
there. No bubble covers the Now Playing bubble: bottom spots sit just above
it, and low spots grow upward. With that bubble off (`NOW_PLAYING=off`, and
for a live learn `LIVE_LEARN_BANNER=off`), bottom spots are at the very bottom. The exact spots are the
lists at the top of `backend/src/fact-generator.ts`. Text size and animation are at the
top of `frontend/obs/obs-overlay.css`; for colors, see [The look](#the-look).

`VERTICAL_AREA` (`top` or `above-chat`; default `top`) is where bubbles go in
the vertical overlay, `frontend/obs/obs-overlay-vertical.html`, a 1080x1920
Browser source (or the size in `VERTICAL_CANVAS_SIZE`) for Twitch Dual Format, TikTok, YouTube Shorts and Instagram Live. It has one spot
in each case, inside the part of the screen those apps leave clear of their
own buttons and chat (`VERTICAL_SAFE` in `backend/src/fact-generator.ts`). Its
bubble size is `BUBBLE_VERTICAL_SCALE` (see [The look](#the-look)), apart from
`BUBBLE_SCALE`, so a landscape and a vertical scene can run at once.

### The look

| Setting | Default | What it does |
|---|---|---|
| `BUBBLE_STYLE` | `classic` | The look of the bubbles and the Now Playing bubble, on both overlays: `classic` (dark blue), `light`, `minimal`, `retro` or `high-contrast` (white on solid black, a yellow frame, the easiest to read). Anything else shows `classic`, with a `[Config]` line in the log. |
| `BUBBLE_ICON` | `style` | The icon at the left of each bubble: `style` (each Style's own; Classic rotates through its set), `notes` (the rotating music symbols and emoji, under any Style), `heart`, `star`, `moon` or `diamond`. Anything else shows the Style's own, with a `[Config]` line in the log. Designers can set any character or image with `--bf-icon` instead (see [DESIGN.md](DESIGN.md)). |
| `BUBBLE_ACCENT` | (empty) | Your own accent color for the border and the Now Playing label, written `#rrggbb` (like `#ff8800`). Used only together with `BUBBLE_BACKGROUND`. |
| `BUBBLE_SCALE` | (empty) | Bubble size on the landscape overlay, from `0.5` to `3` (the app's Standard, Large and Larger are `1`, `1.25` and `1.5`). Empty, or a size outside that range, keeps the size written in `obs-overlay.css`. The app sends a new size live, with no Refresh in OBS. |
| `BUBBLE_VERTICAL_SCALE` | (empty) | The same for the vertical overlay (the app's sizes there are `1`, `1.15` and `1.3`). |
| `CANVAS_SIZE` | (empty) | Your OBS canvas, as width x height, like `1440x1080` (in OBS: **Settings**, then **Video**, **Base (Canvas) Resolution**). Empty means `1920x1080`. On a canvas narrower than 16:9, like 4:3 or 16:10, bubbles and text size to its width, so none run off the right edge. Whole numbers from 480 to 7680, at least as wide as tall, the long side at most 4 times the short one; anything else is ignored, with a `[Config]` line in the log. Set the overlay's Browser source to the same size. |
| `VERTICAL_CANVAS_SIZE` | (empty) | The same for the vertical overlay, like `1080x1350`. Empty means `1080x1920`. It must be taller than wide. On a canvas wider than 9:16, text sizes to its height. When the vertical overlay finds itself in a wide source, the note it shows asks for this size. |
| `BUBBLE_STYLE_FILE` | (empty) | An imported Style: the whole text of a Style file ([docs/DESIGN.md](DESIGN.md#style-files)) on one line. The app sets it from **Import a Style…** or a Style file picked in the Style list. One that fails a check is named in the log, and the Style shows instead. |
| `BUBBLE_BACKGROUND` | (empty) | Your own background color, written `#rrggbb`. The text color is chosen for you, light or dark, so it always reads at WCAG AA contrast (4.5:1). The accent colors the Now Playing label only when it reads that well on the background; otherwise the label uses the text color. |

A style changes colors, the font, corners and the Now Playing bubble's look,
never the text size, the animations or the fact itself. A color that isn't
exactly `#rrggbb`, or only one of the two colors, is ignored with a line in
the log, and the style's own colors show. OBS's Custom CSS box still wins
over any style.

Making your own look? [docs/DESIGN.md](DESIGN.md) lists the settings and selectors that
stay stable, and `frontend/obs/design-preview.html` shows a look without the app.

---

## Sharing song facts with other apps

Off by default. When all three settings below are set, the song on stream goes to that address as soon as it starts, and its facts as they're found, as context the other app may use to answer questions. A fact taken off the stream is taken out there too. The next song is always said after it: with a StreamerSongList queue, its title and artist (`Next song: "Title" by Artist.`); with nothing waiting, or a song source that has no queue, `Next song: not known`, so the other app says so and doesn't make one up. Nothing else is sent, never who requested a song, and paused bubbles aren't shared. When the song list has shown the same song for longer than `STALE_SONG_MINUTES` ([Bubbles on screen](#bubbles-on-screen)), the facts are replaced by a note that the song may have changed, until the next song starts. Each change the other app takes is logged with the song and how many facts (`[Share] Shared "Title": 3 facts`), and failures by reason only; the key and the address are never logged.

Each request is a POST with `Authorization: Bearer <key>` and a JSON body:

```json
{"eventType": "INTEGRATION_STATE", "data": {"channelName": "yourchannel", "sourceId": "bubblefacts", "content": "Now playing: ...", "ttl": 150}}
```

`content` is at most 1,000 characters. `ttl` is in seconds. While a song is on, the same request is sent again every minute, for up to an hour after the song or its facts last changed, so the other app forgets the song by itself within a few minutes if BubbleFacts stops. Empty `content`, with no `ttl`, clears what was sent: when the song ends, or bubbles are paused. Nothing in a request asks the other app to speak.

Building an app that takes these requests? [INTEGRATING.md](INTEGRATING.md) is the how-to.

| Setting | Default | What it does |
|---|---|---|
| `SHARE_FACTS_URL` | (none) | Where facts go. Must be `https`, or `http` on this computer only. |
| `SHARE_FACTS_KEY` | (none) | Your API key for that app. |
| `SHARE_FACTS_CHANNEL` | (none) | The channel the key belongs to. |

## Connection

| Setting | Default | What it does |
|---|---|---|
| `PORT` | `3000` | The port the overlay's server uses on your computer. Change it only if something else already uses 3000. |
| `HOST` | `127.0.0.1` | Which computers may connect. The default allows only your own computer, because the overlay has no password. Set `0.0.0.0` only if OBS runs on a different computer, and only on a network you trust. |

**If you change `PORT` or `HOST`**, the overlay page in OBS needs to know too,
because it can't read this file. Open `frontend/obs/obs-overlay.js`, find this
line near the top, and change it to match:

```js
const SERVER = "127.0.0.1:3000";
```

For example, `"192.168.1.20:3001"` for a server on another computer using port 3001.

---

## Set by the desktop app

The desktop app starts the same server and passes these for you. You don't
need them with a `.env` file.

| Setting | What it does |
|---|---|
| `AI_PROVIDER=builtin`, `MODEL_PATH`, `LLAMA_GPU` | Run the app's built-in AI from the downloaded model file: Llama 3.2 3B for **Standard**, Llama 3.1 8B for **Larger AI** (Settings, General, Advanced). While a switch downloads the new one, `MODEL_PATH` stays on the one already there. `LLAMA_GPU=off` uses the processor only. `AI_PROVIDER=none` uses no AI: songs get Wikidata, MusicBrainz and your own facts. The app uses it while the model downloads and if the built-in AI can't run. |
| `PREPARE_MODEL_PATH` | With **Larger AI** chosen and the Standard model downloaded too: the Standard model writes the first pass of **Prepare my songs**, being faster. Songs it wrote are written again by Larger AI once every song has its first pass. |
| `SSL_CLIENT_ID`, `SSL_STREAMER_ID` | Sent with the app's StreamerSongList sign-in: the app's client ID, and the channel's ID so it's found without its name. |
| `BUBBLEFACTS_TOPICS_DIR` | A folder of your own packs, checked before the examples in `topics`. |
| `BUBBLEFACTS_LOG_DIR` | Where `songs.log` goes. |
| `BUBBLEFACTS_PAUSED` | `1` starts the server with bubbles paused, so a restart while paused stays paused. |
| `BUBBLEFACTS_DATA_DIR` | Where the server keeps its files: `song-facts.json` (your facts for particular songs, and the No facts switches), `wrong-facts.json` (sources marked **Wrong**, per song), `wrong-log.jsonl` (each Wrong press, newest 500), `session.json` (what the current stream has shown), `aired-facts.json` (the facts that went out, newest 500), `play-history.json` (songs seen on stream, never who asked) and `prepared-facts.json` (**Prepare my songs**). All stay on this computer. Without it, the overlay uses a `data` folder in the overlay folder. |
| `BUBBLEFACTS_DOCUMENTS_DIR` | Where the system keeps Documents, tried first for the Streamling, Nightbot and What's Now Playing presets. |
| `BUBBLEFACTS_VERSION` | The app's version, written into the Wrong log. |
| `YOUTUBE_API_KEY` | The YouTube Data API key built into the app, if its build had one (see [Your StreamElements account](#your-streamelements-account)). |

---

## Developer switches

For trying the fact pipeline with a part turned off, to compare results. You
don't need any of these: leave them unset. The app never sets them. The first
eight are read by the fact checker and are `on` unless set to `off`.

| Setting | Default | What it does |
|---|---|---|
| `SECTION_SELECT` | `on` | `off` stops choosing which article sections the AI writes from. `on` prefers the lead and sections that report checkable things (composition, release, charts, awards) over narrative ones (background, development, history), where captions go wrong far more often. |
| `RECEPTION_FILTER` | `on` | `off` keeps reception, legacy and accolades sentences in the sections chosen, as section choice first did. |
| `SERIES_SCOPE` | `on` | `off` reads an article about a whole series' music in full, instead of only the parts about the game playing. |
| `TIERED_SELECTION` | `on` | `off` orders the article's sentences for the AI by section only. |
| `WORK_SCOPE` | `on` | `off` reads every sentence of a game's or other work's article, including ones about another work named in italics. |
| `COVER_SCOPE` | `on` | `off` reads a covered song's article in full, instead of leaving out the original recording's release, charts and sales, which aren't the cover's. |
| `SCOPE_REPAIR` | `on` | `off` shows captions as written, without putting back a scope the AI dropped from its sentence, like "in Japan" or "the arcade version". |
| `QUALIFIER_REPAIR` | `on` | `off` shows captions without putting back a qualifier the AI dropped, like "about", "usually" or a release's region. |
| `STALE_SONG_TEST_MS` | *unset* | For tests: the time a song may stay on the list, in milliseconds, in place of `STALE_SONG_MINUTES`. |
| `NODE_ENV` | *unset* | `test` (set by the test runner) skips writing `songs.log` and shortens the waits between MusicBrainz lookups. |

`PROMPT_STYLE`, `CITE_SENTENCES` and `WIKIPEDIA_CONTACT` are also read
straight from the environment; they are under [Fact checking](#fact-checking).
