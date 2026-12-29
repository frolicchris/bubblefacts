import { askAI } from "./ai-client";
import { config } from "./config";
import { USER_AGENT, WIKI_API } from "./grounding/wikipedia";

// "Check my setup": one small real request to the chosen AI and to each fact source, on the
// paths a stream uses, so a wrong key or a blocked network shows before the stream instead of during it

export const CHECK_MS = 10_000; // per check; all run at once

export interface SetupCheck {
  /** What was checked, as the window names it */
  name: string;
  ok: boolean;
  /** One plain sentence: what happened and, when it failed, what to do */
  says: string;
}

const AI_NAMES: Record<string, string> = { builtin: "The built-in AI", anthropic: "Anthropic", openai: "Your AI service", ollama: "Ollama" };

// The fixed lookups: small, stable, and on the hosts the fact lookups use
const SOURCES: { name: string; url: string; without: string }[] = [
  { name: "Wikipedia", url: `${WIKI_API}?action=query&format=json&titles=Music`, without: "facts will come from Wikidata, MusicBrainz and your own facts only" },
  { name: "Wikidata", url: "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&ids=Q638&props=labels&languages=en", without: "some facts about songs and artists will be missing" },
  { name: "MusicBrainz", url: "https://musicbrainz.org/ws/2/artist/?query=artist:Queen&limit=1&fmt=json", without: "some facts about songs and artists will be missing" },
];

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** Why a check failed, in plain words; `who` names the service. Keys and credit only matter for an AI */
export function plainFailure(who: string, err: unknown, ai = false): string {
  const text = err instanceof Error ? `${err.name} ${err.message} ${String((err as { cause?: unknown }).cause ?? "")}` : String(err);
  if (/timeout|timed out|aborted/i.test(text)) return `${who} didn't answer within ${CHECK_MS / 1000} seconds. Check your internet connection, then try again.`;
  if (ai && /\b401\b|\b403\b|invalid.{0,20}key|api key|authentication|unauthori[sz]ed/i.test(text)) return `${who} turned down the key. Paste a new key in Settings.`;
  if (ai && /\b402\b|credit|billing|quota|insufficient/i.test(text)) return `${who} says the account is out of credit or over its limit. Check your account on their website.`;
  if (/\b429\b|\b503\b|rate.?limit|too many requests/i.test(text)) return `${who} is busy or over its limit right now. Try again in a minute.`;
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|fetch failed|network/i.test(text)) return `${who} can't be reached from this computer. A school or work network, or a firewall, may be blocking it.`;
  return `${who} gave an error. Try again, and if it keeps happening, use Report a problem under Help.`;
}

/** Ask the chosen AI for one word, as a stream would ask it for facts */
export async function checkAI(ask: Ask = defaultAsk): Promise<SetupCheck> {
  const who = AI_NAMES[config.aiProvider] ?? "The AI";
  if (config.aiProvider === "none") return { name: "AI", ok: true, says: "No AI is chosen, so facts come from Wikidata, MusicBrainz and your own facts." };
  const started = Date.now();
  try {
    const { text } = await withTimeout(ask("Reply with the single word: ready"), who);
    if (!text.trim()) return { name: "AI", ok: false, says: `${who} sent back an empty answer. Try again, and if it keeps happening, choose another model or AI in Settings.` };
    return { name: "AI", ok: true, says: `${who} answered in ${seconds(Date.now() - started)}.` };
  } catch (err) {
    // The AIs on this computer: the internet isn't the likely cause
    const local = LOCAL_AI[config.aiProvider];
    const says = plainFailure(who, err, true);
    return { name: "AI", ok: false, says: local && !/turned down|out of credit/.test(says) ? local : says };
  }
}

const LOCAL_AI: Record<string, string> = {
  ollama: "Ollama didn't answer. Make sure the Ollama app is open on this computer, then try again.",
  builtin: "The built-in AI didn't answer. It may still be loading after a start or a download; try again in a minute.",
};

type Ask = (prompt: string) => Promise<{ text: string }>;

/** Past its time the check gives up its turn, so it never holds up a song on the built-in AI */
const defaultAsk: Ask = (prompt) => {
  const until = Date.now() + CHECK_MS;
  return askAI(prompt, { key: null, obsolete: () => Date.now() >= until, waitedForLoad: () => undefined });
};

/** One fixed lookup from a fact source */
export async function checkSource(source: (typeof SOURCES)[number], get: typeof fetch = fetch): Promise<SetupCheck> {
  const started = Date.now();
  try {
    const res = await get(source.url, { signal: AbortSignal.timeout(CHECK_MS), headers: { "User-Agent": USER_AGENT } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await res.arrayBuffer();
    return { name: source.name, ok: true, says: `${source.name} answered in ${seconds(Date.now() - started)}.` };
  } catch (err) {
    return { name: source.name, ok: false, says: `${plainFailure(source.name, err)} Without it, ${source.without}.` };
  }
}

/** Every check at once, in a fixed order */
export async function checkSetup(deps: { ask?: Ask; get?: typeof fetch } = {}): Promise<SetupCheck[]> {
  return Promise.all([checkAI(deps.ask), ...SOURCES.map((s) => checkSource(s, deps.get))]);
}

function withTimeout<T>(work: Promise<T>, who: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${who} timed out`)), CHECK_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
