import { MAX_FACT_CHARS } from "./fact-limits";
import { namesIdentity, sentencesOf, standardBreach } from "./content-standard";
import { neutralBreach } from "./neutral-wording";
import { ABOUT_THE_VIDEO, notForStream } from "./screening/names";
import { escapeRe } from "./text";

// What the people who made a song said about it, word for word from its own article: no AI.
// Shown only when the article plainly says who spoke, and that they made the song

// Sections on how the song came to be; elsewhere quotes are critics', other artists' or about a video
const MAKING_HEADING = /\b(background|writing|written|composition|inspiration|origins?|recording|production|history|development|conception|creation|meaning|lyrics|music|content|theme|themes|story|overview|release)\b/i;
const OTHER_HEADING = /\b(reception|reviews?|video|covers?|versions?|charts?|legacy|live|performances?|usage|media|controvers\w+|lawsuit|legal|plagiarism|dispute|personnel|credits|track listings?|remix\w*|samples?|parod\w+|impact|accolades|awards|death|response|commercial)\b/i;

// A full stop only after an initial, so "in Montreal. Velden" isn't somebody's name
const WORD = String.raw`(?:\p{Lu}\.|\p{Lu}[\p{L}'’-]*)`;
const NAME = String.raw`${WORD}(?:\s+(?:(?:de|da|van|von|la|le|del|der)\s+)?${WORD}){0,3}`;
const SAID = String.raw`(?:said|says|stated|states|explained|explains|recalled|recalls|remembered|remembers|commented|noted|added|adds|revealed|reveals|remarked|told|reflected|wrote|shared|admitted|joked|quipped|elaborated|described|discussed|spoke|talked|responded|replied|agreed|clarified|clarifies|continued|writes|recounted|observed|insisted|saying|stating|commenting|recalling|explaining|adding)`;
const ROLE = String.raw`(?:(?:[Tt]he\s+|[Tt]he band's\s+|[Hh]is\s+|[Hh]er\s+)?(?:[\w,.'’&-]+\s+){0,4}?(?:band member|singer|songwriter|producer|guitarist|bassist|drummer|frontman|vocalist|composer|lyricist|keyboardist|engineer|Singer|Songwriter|Producer|Guitarist|Bassist|Drummer|Frontman|Vocalist|Composer|Lyricist|Keyboardist|Engineer)(?:\s+and\s+\w+)?\s+)?`;
const ADVERBS = String.raw`(?:(?:has|had|have|later|also|once|further|then|would|himself|herself|\w+ly)\s+)*`;
// "Name, the band's guitarist, later told Some Magazine in 2010: "
const BEFORE = new RegExp(String.raw`^(?:\p{Lu}[^"]{2,130}?,\s+(?:with\s+)?)?${ROLE}(${NAME})(?:\s*\([^)]*\)|,\s[^",]{3,60},)?\s+${ADVERBS}${SAID}\b(.{0,160}?)[,:]?\s*$`, "u");
const ACCORDING = new RegExp(String.raw`(?:^|[;,]\s)[Aa]ccording to\s+${ROLE}(${NAME})()(?:[,:]|,\s[^"]{3,160},\s(?:stating|saying|explaining|adding)[^"]{0,40}[,:]?)\s*$`, "u");
// '"...," Name said' and '"...", said Name'
const AFTER = new RegExp(String.raw`^,?\s*(?:${ROLE}(${NAME})\s+${ADVERBS}${SAID}\b|${SAID}\s+${ROLE}(${NAME})(?![\p{L}]))([^".]{0,60})`, "u");
const SAID_AFTER = new RegExp(String.raw`^,?\s*(?:he|she)\s+${ADVERBS}${SAID}\b`, "u");
// Somebody else between the speaker and the quote: "Name wrote that Other startled himself ..., saying"
const SECOND_VOICE = new RegExp(String.raw`\b(?:that|how|when|and|as|by|quot\w+)\s+(?:${NAME}|he|she|they)\b|\bquot(?:es|ed|ing)\b`, "u");
// A sentence about one person: its subject, with no second full name
const SUBJECT = new RegExp(String.raw`^(?:(?:[Aa]ccording to|For)\s+${ROLE}(${NAME}),|(?:\p{Lu}[^",]{2,110},\s+)?${ROLE}(${NAME})\s+\p{Ll})(?!.*\p{Lu}[\p{L}'’.-]+\s+(?:and|with)\s+\p{Lu})`, "u");
const CRITIC = /\b(critics?|reviewers?|journalists?|editors?|columnists?|biographers?|authors?|historians?|musicologists?|scholars?|professors?)\b|^\s*(?:of|for|from)\s+\p{Lu}/iu;
const NOT_A_PERSON = /^(?:The|During|According|While|Both|With|By|From|For|Of|To|Since|Although|However|Later|If|So|Then|That's|Songwriters|Producers|Singers|He|She|They|It|In|On|At|But|And|A|An|His|Her|Their|This|That|When|As|After|Rolling Stone|Billboard|Pitchfork|AllMusic)\b/;
const ROLE_WORD = /^(?:Saxophonist|Percussionist|Pianist|Organist|Violinist|DJ|Actor|Actress|American|British|English|Irish|Scottish|Canadian|Australian|Dutch|Swedish|French|German|Musician|Rapper|Bandmate|Singer|Songwriter|Producer|Guitarist|Bassist|Drummer|Frontman|Vocalist|Composer|Lyricist|Keyboardist|Engineer)\b/;
const PRONOUN = /^((?:\p{Lu}[^"]{2,110}?,\s+)?)(?:He|She|he|she)\s/u;
const MADE_BY = /\b(?:written|co-written|wrote|co-wrote|composed|produced|co-produced|recorded|performed|sung|sang|engineered|arranged|songwriters?|producers?|composers?|lyricists?|guitarist|bassist|drummer|keyboardist|frontman|vocalist|lead singer|engineer|song by|single by)\b/i;

const FIRST_PERSON = /\b(?:I|I'm|I'd|I've|I'll|we|we're|we'd|we've|my|our|me|us)\b/i;
// About making the song, not a tour, a video or a career
const ABOUT_MAKING = /\b(?:song|songs|tune|track|record|recorded|recording|studio|wrote|write|writing|written|lyrics?|words|melody|melodies|chords?|riff|hook|chorus|verses?|bridge|demo|piano|guitar|bass|drums?|beat|groove|synth\w*|vocals?|sang|sing|singing|title|key|tempo|rhythm|mix|tape|played|playing|inspir\w+|idea|minutes)\b/i;
// Leans on something the bubble doesn't show
const LEANS = /^(?:And|But|So|Then|Because|Or|Also|That|This|Those|These|He|She|They|Him|Her|Yes|No|Well|Which|There)\b/;
// A quote that runs a person or the song down isn't for a stream
const SOUR = /\b(?:hate[ds]?|terrible|awful|worst|crap|sucks?|stupid|horrible|embarrass\w*|disaster|regret\w*|sued?|lawsuit|money|fired|fight|fought|died|dead|death|kill\w*|stoned|drunk|hungover|hangovers?|beers?|wine|whiske?y|vodka|tequila|jameson|drink\w*|cigarettes?|high|drugs?|weed|booze|sex\w*|god|jesus)\b/i;
const SWEARING = /\b(?:\w*fuck\w*|\w*shit\w*|piss\w*|bitch\w*|bastards?|ass|asshole|damn\w*|goddamn|hell|cunt|dick|bollocks|arse|wank\w*|bloody|wrists?|suicid\w*|self-destruct\w*|virgin\w*|lust|vaginas?|penis\w*|boobs?|breasts?|tits|naked|nude|orgasm\w*|orgy|porn\w*|horny|erotic\w*|condoms?|slut\w*|whore\w*|rap(?:e|ed|ist)|murder\w*|cocaine|heroin|acid|lsd|pot|joint|smok\w*|abortion\w*|racis\w*|gay|crappy)\b/i;
// Later sentences of an answer stand alone only when they name the song and point at nothing said before
const NAMES_THE_SONG = /\b(?:the|this) (?:song|track|tune|melody|chorus|lyrics?|riff|title)\b/i;
const POINTS_BACK = /\b(?:that|there|those|then|he|she|they|him|her|them)\b/i;
// Points at something the bubble doesn't show: "like that", "the movie", "another [title]", an unnamed "him"
const UNSEEN = /\blike that\b|\bthat(?:'s)?\s+(?:is|was|far|probably|one)\b|\bthat's\s+(?:beautiful|great|good|nice)\b|\b(?:the|this) (?:movie|film|album|record|book|picture|dichotomy)\b(?! (?:compan|label|store|deal))|\b(?:a|such a) record of\b|\banother \[|\bany song\b|\banother song\b|\bout of it\b|\bwhat it was\b|\bsomething that had\b|^One day when\b/i;
// Talk from release week, stale by the time it's shown
const DATED = /\b(?:weeks?|months?) ago\b|\btomorrow\b|\bcan't wait\b|\bwe(?:'ll| will) be\b/i;
const LYRIC = /\s\/\s|\/\s*\p{Lu}|\n/u;

export interface MusicianQuote {
  text: string;
  /** The article's own sentence: what the dashboard shows as the source */
  evidence: string;
}

/** The article's lead, and the paragraphs of its sections on how the song was made */
function makingOf(full: string): { lead: string; paragraphs: string[] } {
  const lead: string[] = [];
  const paragraphs: string[] = [];
  const open: Array<{ level: number; ok: boolean }> = [];
  for (const line of full.split("\n")) {
    const h = /^(==+)\s*([^=]+?)\s*==+\s*$/.exec(line.trim());
    if (h) {
      while (open.length && open[open.length - 1].level >= h[1].length) open.pop();
      const parent = open[open.length - 1];
      const ok = !OTHER_HEADING.test(h[2]) && (parent ? parent.ok : MAKING_HEADING.test(h[2]));
      open.push({ level: h[1].length, ok });
    } else if (!open.length) lead.push(line);
    else if (open[open.length - 1].ok) paragraphs.push(line);
  }
  return { lead: lead.join("\n"), paragraphs };
}

/** The full names a text gives a surname: "Songwriters John Lennon and Paul McCartney" -> Paul McCartney */
function fullNames(surname: string, text: string): string[] {
  const found = [...text.matchAll(new RegExp(String.raw`(?<![\p{L}])((?:${WORD}\s+){1,3})${escapeRe(surname)}(?![\p{L}])`, "gu"))].map((m) => {
    const first = m[1].trim().split(/\s+/);
    while (first.length && (NOT_A_PERSON.test(first[0]) || ROLE_WORD.test(first[0]))) first.shift();
    return first.length ? `${first.join(" ")} ${surname}` : "";
  });
  const count = (n: string) => found.filter((f) => f.endsWith(n)).length;
  // A stray word caught before a name ("Script Danny ...") is rare beside the name itself
  const names = [...new Set(found.filter(Boolean))].filter((n, _, all) => !all.some((o) => o !== n && count(o) >= 3 * count(n)));
  // The shortest form of each: "James Paul McCartney" is Paul McCartney
  return names.filter((n) => !names.some((o) => o !== n && n.endsWith(o)));
}

/** The speaker's full name when the article shows they made the song, else null */
function makerNamed(name: string, full: string, lead: string, artists: string[]): string | null {
  if (NOT_A_PERSON.test(name)) return null;
  let who = name.replace(/['’]s$|\.$/, "");
  while (/\s/.test(who) && ROLE_WORD.test(who)) who = who.replace(/^\S+\s+/, "");
  if (!/\s/.test(who) && !artists.some((a) => a.toLowerCase() === who.toLowerCase())) {
    // The lead settles it: by convention a bare surname later is that person. Two there (brothers): not sure which
    const known = [fullNames(who, `${lead}\n${artists.join("\n")}`), fullNames(who, full)].find((n) => n.length) ?? [];
    if (known.length > 1) return null;
    // A first name ("Jack said"): "Black Jack" elsewhere isn't him
    if (new RegExp(String.raw`(?<![\p{L}])${escapeRe(who)}\s+\p{Lu}\p{Ll}`, "u").test(lead)) return null;
    who = known[0] ?? who;
  }
  if (artists.some((a) => a.toLowerCase() === who.toLowerCase())) return who;
  if (!/\s/.test(who) && !lead.includes(who)) return null;
  return sentencesOf(full.replace(/\n/g, " ")).some((s) => s.includes(who) && MADE_BY.test(s) && !CRITIC.test(s)) ? who : null;
}

// A quote's first words: a sentence, or a clause that stands alone ("it felt like ...", shown after "...")
const STARTS = /^(?:[\p{Lu}\[']|(?:it|we|my|there|when|the|at|you)(?:'\p{L}+)?\s)/u;
const CUT = /\.\.\.|…|\[(?:\.|…|sic|\p{Ll}\])/u;

// "The Last Song I'm Wasting on You": a title, not words somebody said
const isTitle = (quote: string) => {
  const long = quote.split(/\s+/).filter((w) => /\p{L}{4}/u.test(w));
  return long.length > 1 && long.every((w) => /^\P{L}*\p{Lu}/u.test(w));
};

/** Whole sentences of a quote that fit in `room`, on the making of the song, or null */
function excerpt(quote: string, room: number, title: string): string | null {
  const sentences = sentencesOf(quote.trim().replace(/^\[(\p{Lu})\]/u, "$1"));
  for (let i = 0; i < sentences.length; i++) {
    if (LEANS.test(sentences[i]) || !STARTS.test(sentences[i]) || (i > 0 && (!/^\p{Lu}/u.test(sentences[i]) || POINTS_BACK.test(sentences[i])))) continue;
    let out = "";
    for (const next of sentences.slice(i)) {
      if (CUT.test(next) || `${out} ${next}`.trim().length > room) break;
      out = `${out} ${next}`.trim();
    }
    if (out.split(/\s+/).length < 7 || !FIRST_PERSON.test(out) || !ABOUT_MAKING.test(out)) continue;
    if (i > 0 && !NAMES_THE_SONG.test(out) && !(title && out.toLowerCase().includes(title.toLowerCase()))) continue;
    // A nested quote cut in half
    if ((out.match(/(?<!\p{L})'/gu) ?? []).length !== (out.match(/(?<=[\p{L}.,!?])'(?!\p{L})/gu) ?? []).length) continue;
    if (/^\p{Ll}/u.test(out)) out = `...${out}`;
    return out.replace(/,$/, ".").replace(/(?<![.!?]['’]?)$/, ".");
  }
  return null;
}

/** The person a "he" or "she" is: the subject of the nearest sentence back that names one */
function personBefore(told: string[]): string {
  for (let i = told.length - 1; i >= 0 && i >= told.length - 4; i--) {
    const s = told[i].trim();
    if (/^["“]|^(?:[^",]{3,60},\s+)?(?:He|She|he|she)\b/.test(s)) continue;
    const m = SUBJECT.exec(s);
    const who = m?.[1] ?? m?.[2] ?? "";
    return NOT_A_PERSON.test(who) ? "" : who;
  }
  return "";
}

/** Who the words before or after a quote say spoke, or "" */
function speakerOf(before: string, told: string[], after: string): string {
  // "... for an early love; she explained, ": the clause that speaks, and what it follows
  const cut = before.lastIndexOf("; ") + 1;
  const lead = before.slice(cut).trim();
  const earlier = cut ? [...told, before.slice(0, cut - 1)] : told;
  if (lead) {
    const asked = PRONOUN.test(lead) ? lead.replace(PRONOUN, `$1${personBefore(earlier) || "?"} `) : lead;
    const m = BEFORE.exec(cut ? asked.replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : asked) ?? ACCORDING.exec(asked);
    if (m) return SECOND_VOICE.test(m[2]) || CRITIC.test(asked) ? "" : m[1];
    if (!lead.endsWith(":") || CRITIC.test(lead.replace(/^For\s/, ""))) return "";
  }
  // '"One day when I ...," she said, "I ...": half a sentence
  if (/^[^".]{0,60},\s*"/.test(after)) return "";
  if (SAID_AFTER.test(after)) return personBefore(lead ? [...earlier, lead] : earlier);
  const m = AFTER.exec(after);
  return m && !CRITIC.test(m[3]) ? (m[1] ?? m[2]) : "";
}

/** Quotes on the making of the song from its own article, in order. `names`: the song's title and artist */
export function musicianQuotes(full: string, artists: string[], names: string[] = artists): MusicianQuote[] {
  const { lead, paragraphs } = makingOf(full);
  const out: MusicianQuote[] = [];
  for (const p of paragraphs) {
    // An odd number of marks: which open and which close isn't sure
    if ((p.match(/"/g) ?? []).length % 2) continue;
    for (const m of p.matchAll(/(?<=^|[\s(])"([^"]{25,700})"(?=[\s.,;:)]|$)/g)) {
      const quote = m[1];
      if (LYRIC.test(quote) || isTitle(quote)) continue;
      const start = m.index;
      const told = sentencesOf(p.slice(0, start));
      const ended = /[.!?]["”)]?$/.test((told[told.length - 1] ?? "").trim());
      const before = ended ? "" : (told.pop() ?? "");
      const speaker = speakerOf(before, told, p.slice(start + m[0].length));
      const who = speaker && makerNamed(speaker, full, lead, artists);
      if (!who) continue;
      const words = excerpt(quote, MAX_FACT_CHARS - who.length - 7, names[0] ?? "");
      // "Told" with a "you": said to somebody in the studio, not about the song
      if (!words || (/\btold\b/.test(before) && /\byou\b/i.test(words))) continue;
      const text = `${who}: "${words}"`;
      const known = [...names, who];
      if (UNSEEN.test(words) || DATED.test(words) || SOUR.test(words) || SWEARING.test(words) || ABOUT_THE_VIDEO.test(words) || notForStream(text) || standardBreach(text, known) || namesIdentity(text, known) || neutralBreach(text, known)) continue;
      if (!out.some((q) => q.text === text)) out.push({ text, evidence: `${before.trim()} ${m[0]}`.trim() });
    }
  }
  return out;
}
