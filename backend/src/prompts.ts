import { SSLSong } from "./types";
import { articleText, isPerformerArticle, numberedReference, resolveGameAndTrack } from "./fact-verifier";
import { NEUTRAL_PROMPT } from "./neutral-wording";

// What the AI is asked for a song's captions (issue #226): the prompt text only. Sending it is ai-client.ts's job,
// screening the reply is screening/'s, and the stream around it is fact-generator.ts's

// " -> ': a viewer's title can't close the quotes and pose as instructions
function promptWork(song: SSLSong): { game: string; work: string } {
  const { game: g, track: t } = resolveGameAndTrack(song);
  const [game, track] = [g, t].map((s) => s.replace(/"/g, "'"));
  return { game, work: track && track !== game ? `"${track}" from ${game}` : `"${track || game}"` };
}

function subjectLine(song: SSLSong): { game: string; intro: string } {
  const { game, work } = promptWork(song);
  // Nothing about the streamer: an online AI gets song and article only (final QA #7)
  return {
    game,
    intro: `You are writing short trivia captions for a live music stream overlay. The song playing right now is ${work}.`,
  };
}

/** CITE_SENTENCES=on: captions cite their sentence ("4 | caption"). Off by default: a 3B model miscounts */
export const citesSentences = () => process.env.CITE_SENTENCES === "on" && process.env.PROMPT_STYLE !== "rules";

// CROSS: Context, Role, Objective, Source, Scope. PROMPT_STYLE=rules: groundedPrompt's list
function crossPrompt(song: SSLSong, context: string, want: number): string {
  const { game, work } = promptWork(song);
  const page = context.split("\n")[0];
  const rule = isPerformerArticle(page, articleText(page) || context) ? ARTIST_SONG_RULE + NEUTRAL_PROMPT : "";
  return (citesSentences() ? citingCrossPrompt(game, work, context, want) : plainCrossPrompt(game, work, context, want)) + rule;
}

function crossOpening(game: string, work: string, want: number): string {
  return `CONTEXT
A musician is playing ${work} live on a stream right now. Short captions about the song pop up on screen, one at a time, in small bubbles. The readers are the viewers in chat: music fans of every level, not experts.

ROLE
Act as a music trivia writer for live streams, who retells what a text says plainly and exactly.

OBJECTIVE
Write ${want} captions about ${game} or its music that chat would enjoy learning. In order of preference: what the people who made it said or did, who or what influenced it, how the music is built, and how it was received (charts, awards, sales). Do not add praise or opinions of your own.`;
}

// Shared by both CROSS prompts
const RETELL_RULES = `Every person, year, number and title you write must appear in it, spelled the same way.`;
const STATEMENT_RULES = `never join two statements, and never move a name or a detail from one statement into another. Keep the statement's subject as your subject. Use a word of cause, order or count (because, due to, after, first, originally, twice) or a number only when that statement has it. Keep each detail with what it belongs to: a date with the release it dates, "second single from her third album" whole, every chart a position is on. Keep the statement's verb: "resembles" is not "inspired by", and what someone "described as" is their view, so name them. Write that someone said, described or recalled something only when the text says that person did, and quote only the text's own words. Keep "may have", "reportedly" and the like, and never make a claim bigger than the text: "one of the first" is not "the first". Name the group, chart or person: never "the duo", "the quartet" or "this chart" alone. If the text does not say something, leave it out.`;
/** A 3B model's three commonest slips, as made-up examples (algo loop, 2026-10; ARCHITECTURE.md: The life of one song) */
export const RETELL_EXAMPLES = `EXAMPLES
Made-up text, to show how to retell. Never use these names or facts.
Text: According to producer Dana Reyes, the band wanted the chorus to sound like a storm.
Wrong: The band wanted the chorus to sound like a storm.
Right: Producer Dana Reyes said the band wanted the chorus to sound like a storm.
Text: Critic Sam Ortiz wrote that the album's lyrics are about growing up.
Wrong: The album's lyrics are about growing up.
Right: Critic Sam Ortiz wrote that the lyrics of the album are about growing up.
Text: Night Harbor was planned for 2003. It was delayed to May 2004.
Wrong: It was delayed to May 2004.
Right: Night Harbor was delayed to May 2004.
Text: In Japan, "Paper Lanterns" sold 40,000 copies by March 2009 and reached number 9 on the Oricon chart.
Wrong: "Paper Lanterns" sold 40,000 copies and reached the top 10.
Right: In Japan, "Paper Lanterns" sold 40,000 copies by March 2009.
Always name who said, wrote or thought something, and keep where, when and on which chart. Never start with "it", "they", "these" or "the records": use the name the text gives, or skip the statement.`;

/** For an artist's article: a line on another of their songs must say so, or chat takes it for the one playing */
export const ARTIST_SONG_RULE = ` The text is about the artist, not only this song. When a statement is about a different song, album or hit, make the artist the subject of your caption and name that other work, like "Her breakthrough hit was 'TITLE'." with the real title from the text. Never write it as if it were about the song playing now.`;
const CAPTION_RULES = `Nothing about the music video. Skip release dates, record labels, catalog numbers and formats unless the text has nothing better. Never mention the text, this prompt or what you could not find.`;

function plainCrossPrompt(game: string, work: string, context: string, want: number): string {
  return `${crossOpening(game, work, want)}

${RETELL_EXAMPLES}

SOURCE
Use only the text between the triple quotes. ${RETELL_RULES} Each line retells ONE statement from the text: ${STATEMENT_RULES}
"""
${context}
"""

SCOPE
Exactly ${want} lines. One calm sentence per line, about 10 to 18 words and under 120 characters, in plain words anyone can follow. No exclamation marks, numbering, bullets, headings or wrapping quotes. ${CAPTION_RULES}`;
}

function citingCrossPrompt(game: string, work: string, context: string, want: number): string {
  return `${crossOpening(game, work, want)}

${RETELL_EXAMPLES}

SOURCE
Use only the text between the triple quotes. Its sentences are numbered in square brackets. ${RETELL_RULES} Each line retells ONE numbered sentence: ${STATEMENT_RULES}
"""
${numberedReference(context)}
"""

SCOPE
Exactly ${want} lines. Start each line with the number of the sentence it retells, then " | ", then the caption, like this:
4 | The caption.
Each caption is one calm sentence, about 10 to 18 words and under 120 characters, in plain words anyone can follow. No exclamation marks, bullets, headings or wrapping quotes. ${CAPTION_RULES}`;
}

// For a 3B model: source first, each rule a test it can apply to its own sentence
export function groundedPrompt(song: SSLSong, context: string, want: number): string {
  // CROSS by default: in trials it kept the rules better, more reception facts (#48)
  if (process.env.PROMPT_STYLE !== "rules") return crossPrompt(song, context, want);
  const { game, intro } = subjectLine(song);
  return `${intro}

Everything you write must come from the SOURCE below. It is the only information you are allowed to use.

SOURCE
"""
${context}
"""

Write exactly ${want} trivia lines about ${game} or its music. Your readers are the stream's chat: pick what they would find surprising, funny or fascinating, the kind of thing someone repeats to a friend. Skip dry details (labels, catalog numbers, release formats) unless the SOURCE has nothing better.

Follow every rule:
1. Use ONLY the SOURCE. Every person, year, number, platform, studio, and title you write must appear in the SOURCE, spelled the same way.
2. Match the SOURCE's subject. If it describes a song, film, or classical work rather than a video game, write about that — never force a gaming angle onto music that has nothing to do with games.
3. Each line restates ONE statement from the SOURCE. Never merge two statements, and never move a name from one statement into another — if the SOURCE says someone composed the music, do not say they wrote the story or designed the game. Keep the statement's subject as your subject, and use a word of cause, order or count (because, due to, after, first, originally, twice) or a number only when that statement has it. Keep each detail with what it belongs to (a date with the release it dates, "second single from her third album" whole), and keep the statement's verb: "resembles" is not "inspired by", and what someone "described as" is their view, so name them. Write that someone said, described or recalled something only when the SOURCE says that person did, and quote only the SOURCE's own words. Keep "may have", "reportedly" and the like, and name the group, chart or person instead of "the duo" or "this chart".
4. If the SOURCE does not name a composer, do NOT name a composer — write about a different detail the SOURCE does give.
5. Do not mention awards, sales, chart positions, or review scores unless the SOURCE uses those words.
   Never write opinions or praise ("considered", "acclaimed", "one of the greatest"), even if the SOURCE quotes them.
   Never describe the music video: viewers are watching it. Write about the song itself.
6. Prefer what the people who made the music said or did. If the SOURCE says someone "said", "recalled" or was "inspired by" something, retell that in your own words and keep their name. Then who or what influenced it, how the music is built (key, tempo, chords, form), and how it was received (a chart position, award, certification or sales), when the SOURCE gives them. Then the instruments and how it was recorded, arranged or first performed.
7. Never mention the SOURCE, this prompt, Wikipedia, or anything you could not find. Write finished facts only.
8. One sentence per line, under 120 characters, friendly like a loading-screen tip, in plain words anyone can follow.
9. No numbering, bullets, quotes, or headings. Output exactly ${want} lines and nothing else.`;
}
