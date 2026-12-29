# BubbleFacts™

[![Check](https://github.com/frolicchris/bubblefacts/actions/workflows/check.yml/badge.svg)](https://github.com/frolicchris/bubblefacts/actions/workflows/check.yml)
[![Release](https://img.shields.io/github/v/release/frolicchris/bubblefacts?include_prereleases)](https://github.com/frolicchris/bubblefacts/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Fun facts about the song you're playing, right on your stream.**

For musicians and DJs who stream with OBS Studio or Streamlabs Desktop, on any
platform.
BubbleFacts follows the song you're playing and shows short facts from
Wikipedia and open music databases in game-inspired bubbles in OBS, each one
checked against its source. It reads your
[StreamerSongList](https://streamersonglist.com) or
[StreamElements](https://streamelements.com) song requests, or the text file
your music app keeps, such as Streamling, Nightbot's or What's Now Playing's. The
captions are written by a small AI model, and the app itself was written with
an AI coding agent: see [AI disclosure](#ai-disclosure).

![Three fact bubbles and a Now Playing bubble over a dark background](docs/demo.png)

## Download

**[Download BubbleFacts](https://bubblefacts.frolic.org/download.html)** from
the website. It's free, for Mac, Windows and Linux.

On Windows, the
[Microsoft Store](https://apps.microsoft.com/detail/9PP5TXRLTF4Z) version is
preferred: it opens with no warning, and the Store keeps it up to date.

[<img src="site/assets/microsoft-store-badge.svg" width="200" alt="Download from the Microsoft Store">](https://apps.microsoft.com/detail/9pp5txrltf4z?referrer=appbadge&mode=full)

Already have it? See [Updating to a newer version](https://bubblefacts.frolic.org/download.html#update): your settings are kept.

The app isn't signed yet, so the first time you open it, your computer may
ask you to confirm. The [download page](https://bubblefacts.frolic.org/download.html#first-launch)
shows exactly what to click.

## Get running in three steps

1. **Install and confirm.** Install it like any app, and confirm it the first
   time you open it.
2. **Connect your songs.** Click **Sign in with StreamerSongList** and sign in
   with Twitch. Take requests through StreamElements instead? Choose
   **StreamElements** and paste your JWT token from the StreamElements
   dashboard. Use Streamling or Nightbot's desktop app? Choose
   **Now playing file**, then **Streamling** or **Nightbot**. A DJ using
   What's Now Playing? Choose it there too. Another music
   app that writes the song to a text file works too: **Another app's file**.
3. **Put BubbleFacts on your stream.** Drag the tile from the app into the
   **Sources** list in OBS. A test bubble appears, and the app says
   **It's on your stream!**

No coding. No Terminal. No AI setup. BubbleFacts finishes getting ready in the
background, so you don't wait for it. Want to make it yours? Pick a bubble
**Style** or your own colors, tell it you play your own compositions or do live
learns, or add custom facts, any time in Settings. Streaming vertically too?
There's a vertical overlay. With the AI on your computer, **Prepare my songs**
writes facts for your songs ahead of time, while OBS is closed, so they show
the moment a song starts. The [setup guide](https://bubblefacts.frolic.org/guide.html) shows every click.

Setup for your song source:
[StreamerSongList](https://bubblefacts.frolic.org/streamersonglist.html),
[StreamElements](https://bubblefacts.frolic.org/streamelements.html),
[Nightbot](https://bubblefacts.frolic.org/nightbot.html),
[Streamling](https://bubblefacts.frolic.org/streamling.html), or
[a now playing file](https://bubblefacts.frolic.org/now-playing-file.html)
(What's Now Playing and other music apps). StreamElements and Nightbot move on
by themselves when a song ends. On StreamerSongList, with your hands on your
instrument? [Move your song list on without the mouse](https://bubblefacts.frolic.org/mark-played.html)
with a chat command a mod or a stream bot can use.

## How the facts are checked

When a song starts, BubbleFacts finds its Wikipedia article (or the game's or
film's), and the AI writes captions **only from that article**, plus a few
lines that name the song from its album's or soundtrack's article when the
song's own says little about how it was made. Every caption
is screened: names, who did what, years, consoles, and award or chart claims
must appear in the article, or it's dropped. Captions that only repeat the
title and artist are dropped too. So is anything that isn't family-friendly or
about the music: scandals, crime, threats, and anything that labels who a
person is. That screening doesn't catch everything: on fresh test sets, about
5 to 10% of facts were still wrong or misleading (a caption can still mix up
details the article does mention), so
**Wrong** next to a fact in the app takes it off your stream, along with the
song's other bubbles from that article, and from the album or soundtrack
article it led to. Playing when you spot it? Mark it
after the song, under **Earlier songs**, where **No facts for this song** and
**No facts for this artist** are one click too.
Basic facts from Wikidata and MusicBrainz, such as a song's year and album,
can show first, the moment the song starts, and the AI's captions follow.
With no article, or none BubbleFacts is sure about, no AI is used: those
databases fill in plain facts, or, for an artist named like a Twitch channel
(with Twitch connected), a line from their Twitch About, or your own facts
show, or nothing.

## AI disclosure

BubbleFacts is developed with AI assistance. Most of the code so far was
generated by [Claude Code](https://claude.com/claude-code), Anthropic's AI
coding agent. The maintainer, Christopher Feyrer
([@frolicchris](https://github.com/frolicchris)), is the human in the loop:
he reviews and tests every change, including on live streams, and is
responsible for everything that's merged or released.

The captions on stream are written from the song's Wikipedia article by a
small AI model, by default Meta's Llama 3.2 on your own computer, then
screened against the article. Facts from Wikidata and MusicBrainz are fixed
sentences filled in from their data, with no AI involved.

Contributions are welcome, with or without AI tools. If you use one, say so in
your pull request and add an `Assisted-by:` trailer to your commits. Details
are in [AI_DISCLOSURE.md](docs/AI_DISCLOSURE.md).

## Help

- [Setup guide](https://bubblefacts.frolic.org/guide.html), step by step
- [Ask in the BubbleFacts Discord community](https://discord.gg/3YS3eWkWrW), in #help
- [Report a problem](https://github.com/frolicchris/bubblefacts/issues/new?template=bug_report.yml).
  In the app, **Report a problem** under **Help and troubleshooting** fills in
  the details for you.
- [Report a wrong fact](https://github.com/frolicchris/bubblefacts/issues/new?template=wrong_fact.yml).
  In the app, click **Wrong** next to it, then **Report it (opens GitHub)**.
- [Beta test report](https://github.com/frolicchris/bubblefacts/issues/new?template=beta_test.yml):
  testing a version before its full release? Tell us how it went. In a beta or
  release candidate, **Send a beta test report** in the app fills in your
  version, computer and log; **Copy beta test report** needs no GitHub account.
- [Security policy](.github/SECURITY.md): report security problems privately.

Only the newest release on your update channel (Stable or Beta) is supported;
the app tells you when there's a new
one. What every 2.x release keeps working, and how security problems are
handled, is in [SECURITY.md](.github/SECURITY.md#what-2x-promises).

## Join in

[Say hello in the BubbleFacts Discord community](https://discord.gg/3YS3eWkWrW),
share an idea or hear about new versions. Know a music content
creator who'd enjoy it? Send them the [website](https://bubblefacts.frolic.org).

## For developers

- **[Contributing](.github/CONTRIBUTING.md):** how to report, build the app from
  source, and send a change.
- [Manual setup (command line)](docs/MANUAL-SETUP.md): run the overlay with
  Node.js and a settings file, without the app.
- [How it works](docs/ARCHITECTURE.md), and why. Read it before changing how
  facts are found or checked.
- [Every setting](docs/CONFIG.md) for the command-line version.
- [Desktop app design](docs/DESKTOP-APP.md)

## Credits and license

Facts are rewritten from Wikipedia, whose text is shared under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Facts from
[Wikidata](https://www.wikidata.org) and [MusicBrainz](https://musicbrainz.org)
use their public domain ([CC0](https://creativecommons.org/publicdomain/zero/1.0/))
data. If you publish recordings, credit the sources in your description: bare
facts aren't covered by copyright, but wording taken from an article can be.
**Copy credit line**, under **Help and troubleshooting** in the app, copies this line:
`Song facts from Wikipedia (CC BY-SA 4.0), Wikidata and MusicBrainz, shown with BubbleFacts.`
(Not legal advice, and a credit line alone doesn't settle every possible use.)
**Copy the last stream's facts**, next to it, copies every fact your last stream
showed, song by song, each with its source and link, for a post or a video
description.

Built with Llama. The app's built-in AI is Meta's Llama 3.2 3B, used under the
[Llama 3.2 Community License](https://www.llama.com/llama3_2/license/). With
Larger AI chosen in Settings, it is Meta's Llama 3.1 8B, used under the
[Llama 3.1 Community License](https://www.llama.com/llama3_1/license/).

The open source software BubbleFacts ships, and each license, is listed in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Thank you to our beta testers,
DarkN8V, Epic Realms, izzyparadox, MacYoda, Rx7man and SaxDragon, to charliesbeats, the best mod ever, and to everyone who tried BubbleFacts,
asked a question or shared an idea.

Made by Christopher Feyrer (@frolicchris) with Claude Code, Anthropic's AI
coding agent: see [AUTHORS.md](AUTHORS.md) and the
[AI disclosure](docs/AI_DISCLOSURE.md). The code is © 2026 Christopher Feyrer, [MIT licensed](LICENSE). The BubbleFacts name and logo are
trademarks and aren't covered by the MIT license: forks
are welcome, under a different name. See the [trademark policy](TRADEMARKS.md).
BubbleFacts is not affiliated with or endorsed by any of the apps and services it works with.
