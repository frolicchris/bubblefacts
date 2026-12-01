jest.mock("./config", () => ({ config: { groundingTimeoutMs: 5000, topic: "general" } }));

import { MAX_FACT_CHARS } from "./fact-verifier";
import { articleItem, articleItemFrom, artistFactsFromEntity, clearArticleItemCache, factsFromEntity, pickArtistOrGame, pickSong, placeOrTeamFrom, plainDate, rankedClaims, searchLanguage, searchLanguages, songItemFacts, wikidataFacts } from "./wikidata";
import { parseInfobox } from "./infobox";

describe("pickSong", () => {
  const lostBoy = [
    { id: "Q1", label: "Lost Boy", description: "single by Ruth B" },
    { id: "Q2", label: "Lost Boy", description: "2015 film directed by Tara Miele" },
  ];

  it("matches the song by title and the artist named in its description", () => {
    const hits = [{ id: "Q107619633", label: "Industry Baby", description: "2021 single by Lil Nas X and Jack Harlow" }];
    expect(pickSong(hits, "INDUSTRY BABY", "Lil Nas X, Jack Harlow")).toBe("Q107619633");
  });

  it("matches a game track through the game named in its description", () => {
    const hits = [{ id: "Q138753162", label: "MEGALOVANIA", description: "track #100 in the Undertale Soundtrack" }];
    expect(pickSong(hits, "Megalovania", "Undertale")).toBe("Q138753162");
  });

  it("never takes a same-named song by someone else, or a film", () => {
    // "The Midnight - Lost Boy": Wikidata only has Ruth B's song
    expect(pickSong(lostBoy, "Lost Boy", "The Midnight")).toBeNull();
  });
});

describe("factsFromEntity", () => {
  const item = (claims: Record<string, unknown[]>) => ({
    id: "Q1",
    claims: Object.fromEntries(
      Object.entries(claims).map(([p, vals]) => [p, vals.map((value) => ({ mainsnak: { datavalue: { value } } }))])
    ),
  });
  const labels = {
    Q10: { id: "Q10", labels: { en: { value: "Toby Fox" } } },
    Q11: { id: "Q11", labels: { en: { value: "Undertale Soundtrack" } } },
    Q12: { id: "Q12", labels: { en: { value: "Billboard Hot 100" } } },
  };

  it("writes one plain sentence per statement, naming the song", () => {
    const facts = factsFromEntity(
      item({
        P86: [{ id: "Q10" }],
        P676: [{ id: "Q10" }],
        P577: [{ time: "+2015-09-15T00:00:00Z" }],
        P361: [{ id: "Q11" }],
        P2291: [{ id: "Q12" }],
      }),
      labels,
      "Megalovania"
    );
    expect(facts).toEqual([
      '"Megalovania" was written by Toby Fox.',
      '"Megalovania" came out in 2015 and appears on Undertale Soundtrack.',
      '"Megalovania" made the Billboard Hot 100.',
    ]);
  });

  it("uses the earliest release year and skips statements without a label", () => {
    const facts = factsFromEntity(
      item({ P577: [{ time: "+2019-01-01T00:00:00Z" }, { time: "+2017-05-05T00:00:00Z" }], P162: [{ id: "Q99" }] }),
      labels,
      "Song"
    );
    expect(facts).toEqual(['"Song" came out in 2017.']);
  });
});

describe("titles in other scripts (review)", () => {
  it("searches in the title's language", () => {
    expect(searchLanguage("紅蓮華")).toBe("ja");
    expect(searchLanguage("アイドル")).toBe("ja");
    expect(searchLanguage("강남스타일")).toBe("ko");
    expect(searchLanguage("Gurenge")).toBe("en");
  });

  it("matches a Japanese description naming the artist in Latin letters", () => {
    expect(pickSong([{ id: "Q65278185", label: "紅蓮華", description: "LiSAの楽曲" }], "紅蓮華", "LiSA")).toBe("Q65278185");
    expect(pickSong([{ id: "Q1", label: "紅蓮華", description: "日本のアダルトゲーム" }], "紅蓮華", "LiSA")).toBeNull();
  });
});

describe("statement ranks (review)", () => {
  it("drops deprecated statements and prefers preferred ones", () => {
    const e = {
      id: "Q1",
      claims: {
        P577: [
          { rank: "deprecated", mainsnak: { datavalue: { value: { time: "+1900-01-01T00:00:00Z" } } } },
          { rank: "normal", mainsnak: { datavalue: { value: { time: "+1999-01-01T00:00:00Z" } } } },
          { rank: "preferred", mainsnak: { datavalue: { value: { time: "+2000-01-01T00:00:00Z" } } } },
        ],
      },
    };
    expect(rankedClaims(e, "P577")).toHaveLength(1);
    expect(factsFromEntity(e, {}, "Song")).toEqual(['"Song" came out in 2000.']);
  });
});

describe("artistFactsFromEntity (issue #255)", () => {
  const ids = (...list: string[]) => list.map((id) => ({ mainsnak: { datavalue: { value: { id } } } }));
  const time = (t: string) => [{ mainsnak: { datavalue: { value: { time: t } } } }];
  const labels = Object.fromEntries(
    [["Q10", "Harborview"], ["Q11", "dream pop"], ["Q12", "shoegaze"], ["Q13", "Kenji Arata"], ["Q14", "Hollow Pine Inc."], ["Q15", "Some Records"]].map(([id, value]) => [id, { id, labels: { mul: { value } } }])
  );

  it("tells when and where a band formed, its genres and labels in one bubble", () => {
    const band = { id: "Q1", labels: { en: { value: "Velvet Lark" } }, descriptions: { en: { value: "American dream pop band" } }, claims: { P31: ids("Q215380"), P571: time("+1994-00-00T00:00:00Z"), P740: ids("Q10"), P136: ids("Q11", "Q12"), P264: ids("Q15") } };
    expect(artistFactsFromEntity(band, labels)).toEqual(["Velvet Lark formed in Harborview in 1994. Genres include dream pop and shoegaze. Record labels include Some Records."]);
  });

  it("tells when a singer was born, and reads labels given for every language", () => {
    const singer = { id: "Q2", labels: { mul: { value: "Dana Reyes" } }, descriptions: { en: { value: "English singer" } }, claims: { P31: ids("Q5"), P569: time("+1950-03-01T00:00:00Z"), P264: ids("Q15") } };
    expect(artistFactsFromEntity(singer, labels)).toEqual(["Dana Reyes was born in 1950. Record labels include Some Records."]);
  });

  it("names no placeholder such as self-released as a record label (#586)", () => {
    const withSelf = { ...labels, Q16: { id: "Q16", labels: { en: { value: "self-released" } } } };
    const singer = { id: "Q2", labels: { mul: { value: "Dana Reyes" } }, descriptions: { en: { value: "English singer" } }, claims: { P31: ids("Q5"), P569: time("+1950-03-01T00:00:00Z"), P264: ids("Q16", "Q15") } };
    expect(artistFactsFromEntity(singer, withSelf)).toEqual(["Dana Reyes was born in 1950. Record labels include Some Records."]);
  });

  it("tells who scored and made a game, without doubling a name's final period", () => {
    const game = { id: "Q3", labels: { en: { value: "Starfall Saga" } }, descriptions: { en: { value: "1996 video game" } }, claims: { P86: ids("Q13"), P178: ids("Q14"), P577: time("+1996-05-01T00:00:00Z") } };
    expect(artistFactsFromEntity(game, labels)).toEqual(["The music of Starfall Saga is by Kenji Arata.", "Starfall Saga was developed by Hollow Pine Inc."]);
  });
});

describe("Han-only titles (#183)", () => {
  it("tries Japanese, then Chinese, then English for Han characters alone", () => {
    expect(searchLanguages("星空旋律")).toEqual(["ja", "zh", "en"]);
    expect(searchLanguage("星空旋律")).toBe("ja");
  });

  it("keeps one language for titles with kana, Hangul or Cyrillic, and Latin titles", () => {
    expect(searchLanguages("星空のワルツ")).toEqual(["ja"]); // kanji with kana is Japanese
    expect(searchLanguages("별빛 노래")).toEqual(["ko"]);
    expect(searchLanguages("Звёздная песня")).toEqual(["ru"]);
    expect(searchLanguages("Starlight Waltz")).toEqual(["en"]);
  });

  it("matches a Chinese description that names the artist in Han characters", () => {
    const hits = [{ id: "Q1", label: "星空旋律", description: "林小雨演唱的歌曲" }];
    expect(pickSong(hits, "星空旋律", "林小雨")).toBe("Q1");
    expect(pickSong(hits, "星空旋律", "陈大文")).toBeNull();
    expect(pickSong([{ id: "Q2", label: "星空旋律", description: "1994年電影" }], "星空旋律", "林小雨")).toBeNull();
    expect(pickSong([{ id: "Q3", label: "星空旋律", description: "林小雨的單曲" }], "星空旋律", "林小雨")).toBe("Q3");
  });
});

describe("wikidataFacts for a Han-only title (#183)", () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  /** Fake Wikidata: searches answer by language, entity lookups with a small song item */
  function fakeWikidata(byLanguage: Record<string, unknown[]>) {
    const languages: string[] = [];
    global.fetch = jest.fn(async (url: string | URL | Request) => {
      const u = new URL(String(url));
      let body: unknown = {};
      if (u.searchParams.get("action") === "wbsearchentities") {
        languages.push(u.searchParams.get("language") ?? "");
        body = { search: byLanguage[u.searchParams.get("language") ?? ""] ?? [] };
      } else {
        const ids = (u.searchParams.get("ids") ?? "").split("|");
        body = {
          entities: Object.fromEntries(
            ids.map((id) => [
              id,
              id === "Q5001"
                ? { id, claims: { P577: [{ mainsnak: { datavalue: { value: { time: "+1990-01-01T00:00:00Z" } } } }] } }
                : { id },
            ])
          ),
        };
      }
      return { ok: true, json: async () => body } as Response;
    }) as unknown as typeof fetch;
    return languages;
  }
  const song = (title: string, artist: string) => ({ title, artist });
  const hit = (label: string) => ({ id: "Q5001", label, description: "1990 single by Lin Xiaoyu" });

  it("stops at Japanese when it finds the song", async () => {
    const languages = fakeWikidata({ ja: [hit("星空旋律")] });
    expect(await wikidataFacts(song("星空旋律", "Lin Xiaoyu"))).toEqual(['"星空旋律" came out in 1990.']);
    expect(languages).toEqual(["ja"]);
  });

  it("goes on to Chinese when Japanese finds no song", async () => {
    const languages = fakeWikidata({ ja: [{ id: "Q9", label: "月光小夜曲", description: "2001 film" }], zh: [hit("月光小夜曲")] });
    expect(await wikidataFacts(song("月光小夜曲", "Lin Xiaoyu"))).toEqual(['"月光小夜曲" came out in 1990.']);
    expect(languages).toEqual(["ja", "zh"]);
  });

  it("ends with English, and gives nothing when no search finds the song", async () => {
    const languages = fakeWikidata({});
    expect(await wikidataFacts(song("夜空之歌", "Lin Xiaoyu"))).toEqual([]);
    expect(languages).toEqual(["ja", "zh", "en"]);
  });
});

describe("more data facts (#256)", () => {
  const claim = (value: unknown, rank?: string) => ({ rank, mainsnak: { datavalue: { value } } });
  const song = (claims: Record<string, unknown[]>, description = "1990 single by Lin Xiaoyu") => ({
    id: "Q1",
    descriptions: { en: { value: description } },
    claims: Object.fromEntries(Object.entries(claims).map(([p, vals]) => [p, vals.map((v) => claim(v))])),
  });
  const named = (...pairs: Array<[string, string, string?]>) =>
    Object.fromEntries(pairs.map(([id, value, description]) => [id, { id, labels: { en: { value } }, ...(description ? { descriptions: { en: { value: description } } } : {}) }]));
  const L = named(["Q20", "Old Harbor Song"], ["Q21", "Harbor Remix"], ["Q22", "Harbor Sample"], ["Q23", "Harbor Third"], ["Q24", "Opening Night", "1989 single by Lin Xiaoyu"],
    ["Q25", "Closing Night", "1991 single by Lin Xiaoyu"], ["Q26", "Japanese"], ["Q27", "English"], ["Q28", "no linguistic content"], ["Q29", "Korean"],
    ["Q30", "Q12345"], ["Q31", "Harbor Lights", "1990 single by Lin Xiaoyu"], ["Q32", "Quiet Pier", "1956 song performed by Chen Dawen"],
    ["Q33", "Old Harbor Song (Chen Dawen song)"]);
  const t = "Harbor Lights";

  it("says what a song is based on, naming the other work and no artist", () => {
    expect(factsFromEntity(song({ P144: [{ id: "Q20" }] }), L, t)).toEqual(['"Harbor Lights" is based on "Old Harbor Song".']);
  });

  it("skips a based-on work with the song's own name, a missing label and a bare item number", () => {
    expect(factsFromEntity(song({ P144: [{ id: "Q31" }] }), L, t)).toEqual([]);
    expect(factsFromEntity(song({ P144: [{ id: "Q999" }] }), L, t)).toEqual([]);
    expect(factsFromEntity(song({ P144: [{ id: "Q30" }] }), L, t)).toEqual([]);
    expect(factsFromEntity(song({ P144: [{ id: "Q31" }, { id: "Q20" }] }), L, t)).toEqual(['"Harbor Lights" is based on "Old Harbor Song".']);
  });

  it("names at most two derivative works, without crediting them to anyone", () => {
    const facts = factsFromEntity(song({ P4969: [{ id: "Q21" }, { id: "Q22" }, { id: "Q23" }] }), L, t);
    expect(facts).toEqual(['Derivative works of "Harbor Lights" include "Harbor Remix" and "Harbor Sample".']);
    expect(factsFromEntity(song({ P4969: [{ id: "Q31" }, { id: "Q21" }] }), L, t)).toEqual(['Derivative works of "Harbor Lights" include "Harbor Remix".']);
    expect(factsFromEntity(song({ P4969: [{ id: "Q31" }] }), L, t)).toEqual([]);
  });

  it("names the single before and after only for a single", () => {
    const claims = { P155: [{ id: "Q24" }], P156: [{ id: "Q25" }] };
    expect(factsFromEntity(song(claims), L, t)).toEqual([
      '"Harbor Lights" came after the single "Opening Night".',
      '"Harbor Lights" was followed by the single "Closing Night".',
    ]);
    expect(factsFromEntity(song({ P156: [{ id: "Q25" }] }), L, t)).toEqual(['"Harbor Lights" was followed by the single "Closing Night".']);
    expect(factsFromEntity(song(claims, "track #4 in the Harbor Soundtrack"), L, t)).toEqual([]);
  });

  it("skips a neighbor that isn't described as a single, a missing one and one with the song's own name", () => {
    // An earlier song a single covers is not "the single before"
    expect(factsFromEntity(song({ P155: [{ id: "Q32" }] }), L, t)).toEqual([]);
    expect(factsFromEntity(song({ P155: [{ id: "Q999" }], P156: [{ id: "Q31" }] }), L, t)).toEqual([]);
    expect(factsFromEntity(song({ P155: [{ id: "Q32" }, { id: "Q24" }] }), L, t)).toEqual([]); // two, so unclear which
  });

  it("skips two neighbors on one side, and a neighbor released on the wrong side of the song", () => {
    // Two "follows" means two series (a duet): which one is meant is unknown
    expect(factsFromEntity(song({ P155: [{ id: "Q24" }, { id: "Q25" }] }), L, t)).toEqual([]);
    // "Followed by" a single from 1981 when the song is from 1990, and the reverse
    expect(factsFromEntity(song({ P156: [{ id: "Q24" }] }), L, t)).toEqual([]);
    expect(factsFromEntity(song({ P155: [{ id: "Q25" }] }), L, t)).toEqual([]);
  });

  it("drops a disambiguation in brackets from a label", () => {
    expect(factsFromEntity(song({ P144: [{ id: "Q33" }] }), L, t)).toEqual(['"Harbor Lights" is based on "Old Harbor Song".']);
  });

  it("names the language of the lyrics only when it isn't English", () => {
    expect(factsFromEntity(song({ P407: [{ id: "Q26" }] }), L, t)).toEqual(['The lyrics of "Harbor Lights" are in Japanese.']);
    expect(factsFromEntity(song({ P407: [{ id: "Q29" }, { id: "Q27" }] }), L, t)).toEqual(['The lyrics of "Harbor Lights" are in Korean and English.']);
    expect(factsFromEntity(song({ P407: [{ id: "Q27" }] }), L, t)).toEqual([]);
    expect(factsFromEntity(song({ P407: [{ id: "Q28" }] }), L, t)).toEqual([]); // an instrumental has no lyrics
    expect(factsFromEntity(song({ P407: [{ id: "Q999" }] }), L, t)).toEqual([]);
  });

  it("gives the first performance to the precision Wikidata has", () => {
    const at = (time: string, precision: number) => ({ time, precision });
    expect(factsFromEntity(song({ P1191: [at("+1987-03-03T00:00:00Z", 11)] }), L, t)).toEqual(['"Harbor Lights" was first performed on March 3, 1987.']);
    expect(factsFromEntity(song({ P1191: [at("+1987-03-01T00:00:00Z", 10)] }), L, t)).toEqual(['"Harbor Lights" was first performed in March 1987.']);
    expect(factsFromEntity(song({ P1191: [at("+1987-01-01T00:00:00Z", 9), at("+1986-06-06T00:00:00Z", 11)] }), L, t)).toEqual([
      '"Harbor Lights" was first performed on June 6, 1986.',
    ]);
  });

  it("skips a first performance that is only a decade, unreadable, before the year 1000 or has no precision", () => {
    expect(plainDate({ time: "+1980-01-01T00:00:00Z", precision: 8 })).toBeNull();
    expect(plainDate({ time: "+0900-01-01T00:00:00Z", precision: 9 })).toBeNull();
    expect(plainDate({ time: "-0100-01-01T00:00:00Z", precision: 9 })).toBeNull();
    expect(plainDate({ time: "+1987-00-00T00:00:00Z", precision: 10 })).toBeNull();
    expect(plainDate({ time: "+1987-02-30T00:00:00Z" })).toBeNull();
    expect(plainDate("1987")).toBeNull();
    expect(plainDate(undefined)).toBeNull();
    expect(factsFromEntity(song({ P1191: [{ time: "soon", precision: 9 }] }), L, t)).toEqual([]);
  });

  it("ignores deprecated statements and reads preferred ones first", () => {
    const e = {
      id: "Q1",
      claims: { P144: [{ rank: "deprecated", mainsnak: { datavalue: { value: { id: "Q20" } } } }, { rank: "normal", mainsnak: { datavalue: { value: { id: "Q21" } } } }] },
    };
    expect(factsFromEntity(e, L, t)).toEqual(['"Harbor Lights" is based on "Harbor Remix".']);
  });

  it("keeps the older facts first", () => {
    const facts = factsFromEntity(song({ P577: [{ time: "+1990-05-05T00:00:00Z" }], P144: [{ id: "Q20" }] }), L, t);
    expect(facts).toEqual(['"Harbor Lights" came out in 1990.', '"Harbor Lights" is based on "Old Harbor Song".']);
  });
});

describe("wikidataFacts with no artist (issue #261)", () => {
  it("does not look up a song whose artist field means no artist", async () => {
    const fetchMock = jest.fn(async () => { throw new Error("offline"); });
    const real = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      for (const artist of ["Traditional", "Trad.", "Anon.", "Anonymous", "Unknown", "Folk"]) {
        expect(await wikidataFacts({ title: "Marigold Lane", artist })).toEqual([]);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      global.fetch = real;
    }
  });
});

describe("basic facts in one bubble (#256)", () => {
  const claim = (value: unknown) => ({ mainsnak: { datavalue: { value } } });
  const item = (claims: Record<string, unknown[]>) => ({ id: "Q1", claims: Object.fromEntries(Object.entries(claims).map(([p, vals]) => [p, vals.map(claim)])) });
  const named = (...pairs: Array<[string, string]>) => Object.fromEntries(pairs.map(([id, value]) => [id, { id, labels: { en: { value } } }]));
  const year = { P577: [{ time: "+2004-06-01T00:00:00Z" }] };

  it("tells a song's year and where it appears together", () => {
    const L = named(["Q2", "Paper Boats"]);
    expect(factsFromEntity(item({ ...year, P361: [{ id: "Q2" }] }), L, "Harbor Lights")).toEqual(['"Harbor Lights" came out in 2004 and appears on Paper Boats.']);
  });

  it("leaves out a part-of that is a disambiguation page or has no name", () => {
    const L = { Q2: { id: "Q2", labels: { en: { value: "-" } }, descriptions: { en: { value: "Wikimedia disambiguation page" } } }, Q3: { id: "Q3", labels: { en: { value: "Paper Boats" } }, descriptions: { en: { value: "Wikimedia list article" } } } };
    expect(factsFromEntity(item({ ...year, P361: [{ id: "Q2" }] }), L, "Harbor Lights")).toEqual(['"Harbor Lights" came out in 2004.']);
    expect(factsFromEntity(item({ ...year, P361: [{ id: "Q3" }] }), L, "Harbor Lights")).toEqual(['"Harbor Lights" came out in 2004.']);
    expect(factsFromEntity(item({ ...year, P361: [{ id: "Q4" }] }), named(["Q4", "–"]), "Harbor Lights")).toEqual(['"Harbor Lights" came out in 2004.']);
  });

  it("says a song appears only on a release, not a country or a discography list", () => {
    const L = { Q2: { id: "Q2", labels: { en: { value: "Northland" } }, descriptions: { en: { value: "country in Northern Europe" } } }, Q3: { id: "Q3", labels: { en: { value: "Moth Choir singles discography" } }, descriptions: { en: { value: "singles discography" } } }, Q4: { id: "Q4", labels: { en: { value: "Paper Boats" } }, descriptions: { en: { value: "2004 studio album by Moth Choir" } } } };
    expect(factsFromEntity(item({ ...year, P361: [{ id: "Q2" }] }), L, "Harbor Lights")).toEqual(['"Harbor Lights" came out in 2004.']);
    expect(factsFromEntity(item({ ...year, P361: [{ id: "Q3" }] }), L, "Harbor Lights")).toEqual(['"Harbor Lights" came out in 2004.']);
    expect(factsFromEntity(item({ ...year, P361: [{ id: "Q2" }, { id: "Q4" }] }), L, "Harbor Lights")).toEqual(['"Harbor Lights" came out in 2004 and appears on Paper Boats.']);
  });

  it("keeps a single fact when only one value is known", () => {
    expect(factsFromEntity(item(year), {}, "Harbor Lights")).toEqual(['"Harbor Lights" came out in 2004.']);
    expect(factsFromEntity(item({ P361: [{ id: "Q2" }] }), named(["Q2", "Paper Boats"]), "Harbor Lights")).toEqual(['"Harbor Lights" appears on Paper Boats.']);
  });

  it("falls back to separate facts when the combination would not fit a bubble", () => {
    const title = "The Long Slow Walk Home Along the Quiet Harbor Wall at Dusk Again";
    const album = "Songs for the Lamplighters of the Eastern Pier and Beyond Again";
    const facts = factsFromEntity(item({ ...year, P361: [{ id: "Q2" }] }), named(["Q2", album]), title);
    expect(facts).toEqual([`"${title}" came out in 2004.`, `"${title}" appears on ${album}.`]);
    expect(`"${title}" came out in 2004 and appears on ${album}.`.length).toBeGreaterThan(MAX_FACT_CHARS);
  });

  describe("about the artist", () => {
    const ids = (...list: string[]) => list.map((id) => ({ id }));
    const labels = named(["Q10", "Harborview"], ["Q11", "dream pop"], ["Q12", "shoegaze"], ["Q15", "Some Records"]);
    const band = (claims: Record<string, unknown[]>) => ({ id: "Q9", labels: { en: { value: "Velvet Lark" } }, descriptions: { en: { value: "American dream pop band" } }, claims: Object.fromEntries(Object.entries(claims).map(([p, v]) => [p, v.map(claim)])) });

    it("joins where and when a band formed with its genres", () => {
      const e = band({ P31: ids("Q215380"), P571: [{ time: "+1994-00-00T00:00:00Z" }], P740: ids("Q10"), P136: ids("Q11", "Q12") });
      expect(artistFactsFromEntity(e, labels)).toEqual(["Velvet Lark formed in Harborview in 1994. Genres include dream pop and shoegaze."]);
    });

    it("keeps a single fact when only the genres are known", () => {
      expect(artistFactsFromEntity(band({ P136: ids("Q11") }), labels)).toEqual(["Velvet Lark's genres include dream pop."]);
    });

    it("starts another bubble when the next sentence would not fit", () => {
      const long = named(["Q10", "A Small Harbor Town Far Up the Windswept Northern Coast Beyond the Lighthouse Road"], ["Q11", "atmospheric chamber folk"], ["Q12", "experimental ambient drone"]);
      const e = band({ P571: [{ time: "+1994-00-00T00:00:00Z" }], P740: ids("Q10"), P136: ids("Q11", "Q12") });
      expect(artistFactsFromEntity(e, long)).toEqual([
        "Velvet Lark formed in A Small Harbor Town Far Up the Windswept Northern Coast Beyond the Lighthouse Road in 1994.",
        "Velvet Lark's genres include atmospheric chamber folk and experimental ambient drone.",
      ]);
    });
  });
});

describe("the matched article's own item (#256)", () => {
  const claim = (value: unknown) => ({ mainsnak: { datavalue: { value } } });
  const ids = (...list: string[]) => list.map((id) => ({ id }));
  const day = (t: string) => ({ time: t, precision: 11 });
  const entity = (label: string, description: string, claims: Record<string, unknown[]>) => ({
    id: "Q1", labels: { en: { value: label } }, descriptions: { en: { value: description } },
    claims: Object.fromEntries(Object.entries(claims).map(([p, v]) => [p, v.map(claim)])),
  });
  const labels = Object.fromEntries(
    [["Q20", "Velvet Lark", "American dream pop band"], ["Q21", "Mara Quill", "Canadian singer"], ["Q22", "Paper Boats", "2004 studio album by Velvet Lark"],
      ["Q23", "dream pop", "music genre"], ["Q24", "shoegaze", "music genre"], ["Q25", "Velvet Lark discography", "Wikimedia list article"], ["Q10", "Harborview", "town"]]
      .map(([id, value, d]) => [id, { id, labels: { en: { value } }, descriptions: { en: { value: d } } }])
  );
  const single = (claims: Record<string, unknown[]>, description = "2004 single by Velvet Lark") =>
    entity("Harbor Lights (Velvet Lark song)", description, { P31: ids("Q134556"), ...claims });
  const facts = (item: ReturnType<typeof articleItemFrom>) => (item?.kind === "song" ? songItemFacts(item).facts : item?.facts ?? []);

  it("tells a song's year, album and genres in one bubble, under the song's own name", () => {
    const item = single({ P577: [day("+2004-06-01T00:00:00Z")], P361: ids("Q22"), P175: ids("Q20"), P136: ids("Q23", "Q24") });
    expect(facts(articleItemFrom(item, labels, ["velvet lark"]))).toEqual([
      '"Harbor Lights" came out in 2004 and appears on Paper Boats. Its genres include dream pop and shoegaze.',
    ]);
  });

  it("forgives the artist field's spelling, as the article match did", () => {
    const item = single({ P577: [day("+2004-06-01T00:00:00Z")], P175: ids("Q20") });
    expect(facts(articleItemFrom(item, labels, ["velvet larke"]))).toEqual(['"Harbor Lights" came out in 2004.']);
  });

  it("gives nothing for another performer's version", () => {
    const item = single({ P577: [day("+2004-06-01T00:00:00Z")], P175: ids("Q21") }, "2004 single by Mara Quill");
    expect(articleItemFrom(item, labels, ["velvet lark"])).toBeNull();
  });

  it("leaves out a year the description contradicts, and a part that isn't a release", () => {
    // The song first came out in 1999; the item is the band's 2004 single of it
    const item = single({ P577: [day("+1999-03-01T00:00:00Z")], P361: ids("Q25"), P136: ids("Q23") });
    expect(facts(articleItemFrom(item, labels, ["velvet lark"]))).toEqual(['The genres of "Harbor Lights" include dream pop.']);
  });

  it("never states a year from a date coarser than a year", () => {
    const item = single({ P577: [{ time: "+2000-00-00T00:00:00Z", precision: 8 }], P136: ids("Q23") }, "single by Velvet Lark");
    expect(facts(articleItemFrom(item, labels, ["velvet lark"]))).toEqual(['The genres of "Harbor Lights" include dream pop.']);
  });

  it("gives nothing for an album, a film or a game", () => {
    for (const [cls, description] of [["Q482994", "2004 studio album by Velvet Lark"], ["Q11424", "2004 film"], ["Q7889", "2004 video game"]]) {
      const item = entity("Paper Boats", description, { P31: ids(cls), P577: [day("+2004-06-01T00:00:00Z")], P175: ids("Q20"), P136: ids("Q23") });
      expect(articleItemFrom(item, labels, ["velvet lark"])).toBeNull();
    }
  });

  it("tells about the artist when the article is the artist's, and only that artist's", () => {
    const band = entity("Velvet Lark", "American dream pop band", { P31: ids("Q215380"), P571: [{ time: "+1994-00-00T00:00:00Z", precision: 9 }], P740: ids("Q10"), P136: ids("Q23") });
    expect(facts(articleItemFrom(band, labels, ["velvet lark"]))).toEqual(["Velvet Lark formed in Harborview in 1994. Genres include dream pop."]);
    expect(articleItemFrom(band, labels, ["mara quill"])).toBeNull();
    const mayor = entity("Velvet Lark", "mayor of Harborview", { P31: ids("Q5"), P569: [{ time: "+1950-00-00T00:00:00Z", precision: 9 }] });
    expect(articleItemFrom(mayor, labels, ["velvet lark"])).toBeNull();
  });

  it("gives no year for an artist Wikidata dates two ways, and says \"the\" before a country", () => {
    const L = { ...labels, Q30: { id: "Q30", labels: { en: { value: "United States" } } } };
    const year = (y: string) => ({ time: `+${y}-00-00T00:00:00Z`, precision: 9 });
    const singer = entity("Mara Quill", "Canadian singer", { P31: ids("Q5"), P569: [year("1984"), year("1983")], P19: ids("Q10") });
    expect(facts(articleItemFrom(singer, L, ["mara quill"]))).toEqual(["Mara Quill was born in Harborview."]);
    // Formed in 1969, and Wikidata's "inception" is the 1992 reunion
    const band = entity("Velvet Lark", "American rock band", { P31: ids("Q5741069"), P571: [year("1992")], P2031: [year("1969")], P740: ids("Q30") });
    expect(facts(articleItemFrom(band, L, ["velvet lark"]))).toEqual(["Velvet Lark formed in the United States."]);
    band.claims.P2031 = [claim(year("1992"))];
    expect(facts(articleItemFrom(band, L, ["velvet lark"]))).toEqual(["Velvet Lark formed in the United States in 1992."]);
  });

  describe("with MusicBrainz's facts for the song", () => {
    const item = { title: "Harbor Lights", year: "2004", partOf: "Paper Boats", genres: ["dream pop"] };

    it("leaves out the year and album MusicBrainz already gives", () => {
      expect(songItemFacts(item, { year: "2004", album: true })).toEqual({ facts: ['The genres of "Harbor Lights" include dream pop.'], dropYear: false });
    });

    it("keeps MusicBrainz's year when it is the earlier one", () => {
      expect(songItemFacts(item, { year: "2001" })).toEqual({ facts: ['"Harbor Lights" appears on Paper Boats. Its genres include dream pop.'], dropYear: false });
    });

    it("shows neither year when Wikidata's is the earlier one", () => {
      expect(songItemFacts(item, { year: "2009", album: true })).toEqual({ facts: ['The genres of "Harbor Lights" include dream pop.'], dropYear: true });
    });
  });

  describe("articleItem", () => {
    const real = global.fetch;
    afterEach(() => {
      global.fetch = real;
      clearArticleItemCache();
    });

    it("reads the item by the page's title and its labels, one request each, and caches them", async () => {
      const item = single({ P577: [day("+2004-06-01T00:00:00Z")], P175: ids("Q20"), P136: ids("Q23") });
      const fetchMock = jest.fn(async (url: string | URL | Request) => {
        const params = new URL(String(url)).searchParams;
        const body = params.get("sites") === "enwiki"
          ? { entities: { Q1: item } }
          : { entities: Object.fromEntries((params.get("ids") ?? "").split("|").map((id) => [id, labels[id]])) };
        return { ok: true, json: async () => body } as Response;
      });
      global.fetch = fetchMock as unknown as typeof fetch;
      const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
      expect(await articleItem("Harbor Lights (Velvet Lark song)", ["velvet lark"])).toEqual({ kind: "song", title: "Harbor Lights", year: "2004", partOf: null, genres: ["dream pop"] });
      await articleItem("Harbor Lights (Velvet Lark song)", ["velvet lark"]);
      log.mockRestore();
      // The item, its labels, and the article's infobox to check the year against
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("titles")).toBe("Harbor Lights (Velvet Lark song)");
    });

    it("gives nothing, and caches nothing, when Wikidata can't be read", async () => {
      const fetchMock = jest.fn(async () => ({ ok: false, status: 429 }) as Response);
      global.fetch = fetchMock as unknown as typeof fetch;
      const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
      expect(await articleItem("Harbor Lights", ["velvet lark"])).toBeNull();
      expect(await articleItem("Harbor Lights", ["velvet lark"])).toBeNull();
      warn.mockRestore();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("gives no year when the article's infobox dates the song another year (#256)", async () => {
      const item = single({ P577: [day("+1998-06-01T00:00:00Z")], P175: ids("Q20"), P136: ids("Q23") }, "single by Velvet Lark");
      global.fetch = jest.fn(async (url: string | URL | Request) => {
        const u = new URL(String(url));
        const params = u.searchParams;
        const body = u.hostname === "en.wikipedia.org"
          ? { query: { pages: [{ revisions: [{ slots: { main: { content: "{{Infobox song\n| name = Harbor Lights\n| released = {{Start date|1999|1|5}}\n}}" } } }] }] } }
          : params.get("sites") === "enwiki"
            ? { entities: { Q1: item } }
            : { entities: Object.fromEntries((params.get("ids") ?? "").split("|").map((id) => [id, labels[id]])) };
        return { ok: true, json: async () => body } as Response;
      }) as unknown as typeof fetch;
      const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
      const found = await articleItem("Harbor Lights (Velvet Lark song, 1999)", ["velvet lark"]);
      log.mockRestore();
      expect(found).toEqual({ kind: "song", title: "Harbor Lights", year: null, partOf: null, genres: ["dream pop"], knownBy: "1998" });
      // No year shown, but a later MusicBrainz one (a re-recording) is still dropped
      expect(found?.kind === "song" && songItemFacts(found, { year: "2003" }).dropYear).toBe(true);
      expect(found?.kind === "song" && songItemFacts(found, { year: "1998" }).dropYear).toBe(false);
    });

    it("doesn't check against an infobox that names another artist, the original's of a cover", async () => {
      const item = single({ P577: [day("+1998-06-01T00:00:00Z")], P175: ids("Q20") }, "single by Velvet Lark");
      global.fetch = jest.fn(async (url: string | URL | Request) => {
        const u = new URL(String(url));
        const body = u.hostname === "en.wikipedia.org"
          ? { query: { pages: [{ revisions: [{ slots: { main: { content: "{{Infobox song\n| artist = [[Moth Choir]]\n| released = 1979\n}}" } } }] }] } }
          : u.searchParams.get("sites") === "enwiki"
            ? { entities: { Q1: item } }
            : { entities: Object.fromEntries((u.searchParams.get("ids") ?? "").split("|").map((id) => [id, labels[id]])) };
        return { ok: true, json: async () => body } as Response;
      }) as unknown as typeof fetch;
      const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
      const found = await articleItem("Harbor Lights (Moth Choir song)", ["velvet lark"]);
      log.mockRestore();
      expect(found).toMatchObject({ kind: "song", year: "1998" });
    });
  });

  it("gives no year-only date without the infobox's year, and keeps it to weigh MusicBrainz's (a tune an earlier record has)", async () => {
    const item = single({ P577: [{ time: "+1955-00-00T00:00:00Z", precision: 9 }], P175: ids("Q20"), P136: ids("Q23") }, "song by Velvet Lark");
    const read = async (infobox: string) => {
      clearArticleItemCache();
      global.fetch = jest.fn(async (url: string | URL | Request) => {
        const u = new URL(String(url));
        const params = u.searchParams;
        const body = u.hostname === "en.wikipedia.org"
          ? { query: { pages: [{ revisions: [{ slots: { main: { content: `{{Infobox song\n| name = Harbor Lights\n${infobox}\n}}` } } }] }] } }
          : params.get("sites") === "enwiki"
            ? { entities: { Q1: item } }
            : { entities: Object.fromEntries((params.get("ids") ?? "").split("|").map((id) => [id, labels[id]])) };
        return { ok: true, json: async () => body } as Response;
      }) as unknown as typeof fetch;
      const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
      const found = await articleItem(`Harbor Lights (${infobox.length} take)`, ["velvet lark"]);
      log.mockRestore();
      return found;
    };
    const none = await read("| genre = jazz");
    expect(none).toMatchObject({ year: null, knownBy: "1955" });
    expect(none?.kind === "song" && songItemFacts(none, { year: "1956" }).dropYear).toBe(true);
    expect(await read("| released = 1955")).toMatchObject({ year: "1955" });
  });

  it("gives no year that the item's own description contradicts anywhere in it (#256)", () => {
    const item = single({ P577: [day("+1998-06-01T00:00:00Z")], P175: ids("Q20") }, "song by Velvet Lark, released in 1999");
    expect(articleItemFrom(item, labels, ["velvet lark"])).toEqual({ kind: "song", title: "Harbor Lights", year: null, partOf: null, genres: [] });
  });

  it("gives nothing when the item is a song of another title than the request (#256)", () => {
    const item = single({ P577: [day("+2004-06-01T00:00:00Z")], P175: ids("Q20") });
    expect(articleItemFrom(item, labels, ["velvet lark"], ["Harbor Nights"])).toBeNull();
    expect(articleItemFrom(item, labels, ["velvet lark"], ["Harbor Lights (2004)"])?.kind).toBe("song");
  });
});

describe("a song item checked against its article's infobox (#256)", () => {
  const claim = (value: unknown) => ({ mainsnak: { datavalue: { value } } });
  const item = (claims: Record<string, unknown[]>, description = "2004 single by Velvet Lark") => ({
    id: "Q1", descriptions: { en: { value: description } },
    claims: Object.fromEntries(Object.entries(claims).map(([p, v]) => [p, v.map(claim)])),
  });
  const L = Object.fromEntries(
    [["Q10", "Ola Brandt"], ["Q11", "Mara Quill"], ["Q12", "Jane Doe"], ["Q13", "Sam Roe"], ["Q14", "Ada Penn"]].map(([id, value]) => [id, { id, labels: { en: { value } } }])
  );
  const box = (fields: string) => {
    const parsed = parseInfobox(`{{Infobox song\n${fields}\n}}`);
    if (!parsed) throw new Error("no infobox");
    return parsed;
  };
  const t = "Harbor Lights";

  it("leaves out a producer list the infobox shows is cut to one name", () => {
    const song = item({ P162: [{ id: "Q10" }] });
    expect(factsFromEntity(song, L, t, box("| producer = {{hlist|[[Ola Brandt]]|Mara Quill|Velvet Lark}}"))).toEqual([]);
    expect(factsFromEntity(song, L, t, box("| producer = [[Ola Brandt]]"))).toEqual(['"Harbor Lights" was produced by Ola Brandt.']);
  });

  it("leaves out a composer list the infobox's writers show is cut", () => {
    const song = item({ P86: [{ id: "Q12" }] });
    expect(factsFromEntity(song, L, t, box("| writer = Jane Doe, Sam Roe, Ada Penn"))).toEqual([]);
    expect(factsFromEntity(item({ P86: [{ id: "Q12" }], P676: [{ id: "Q13" }] }), L, t, box("| writer = Jane Doe, Sam Roe"))).toEqual([
      '"Harbor Lights" was written by Jane Doe and Sam Roe.',
    ]);
  });

  it("says who wrote it, not who wrote what, when only the infobox's names back the item", () => {
    // The item names the composer among the lyricists too; the infobox lists writers, not roles
    const song = item({ P86: [{ id: "Q12" }], P676: [{ id: "Q13" }, { id: "Q12" }] });
    expect(factsFromEntity(song, L, t, box("| writer = Sam Roe, Jane Doe"))).toEqual(['"Harbor Lights" was written by Jane Doe and Sam Roe.']);
  });

  it("tells no credits the article doesn't list, and keeps them for an item with no English article", () => {
    const song = item({ P162: [{ id: "Q10" }], P577: [{ time: "+2004-01-01T00:00:00Z", precision: 11 }] });
    expect(factsFromEntity(song, L, t, box("| released = 2004"))).toEqual(['"Harbor Lights" came out in 2004.']);
    expect(factsFromEntity(song, L, t, null)).toEqual(['"Harbor Lights" came out in 2004.']);
    expect(factsFromEntity(song, L, t)).toEqual(['"Harbor Lights" came out in 2004.', '"Harbor Lights" was produced by Ola Brandt.']);
  });

  it("tells a year-only date only with the infobox's year behind it", () => {
    const song = item({ P577: [{ time: "+1955-00-00T00:00:00Z", precision: 9 }] }, "song by Velvet Lark");
    expect(factsFromEntity(song, L, t, box("| released = 1955"))).toEqual(['"Harbor Lights" came out in 1955.']);
    expect(factsFromEntity(song, L, t, box("| genre = jazz"))).toEqual([]);
    expect(factsFromEntity(song, L, t, null)).toEqual([]);
    expect(factsFromEntity(song, L, t)).toEqual(['"Harbor Lights" came out in 1955.']);
  });

  it("names the single before or after only when the infobox names the same one", () => {
    const labels = { ...L, Q24: { id: "Q24", labels: { en: { value: "Opening Night" } }, descriptions: { en: { value: "single by Velvet Lark" } } }, Q25: { id: "Q25", labels: { en: { value: "Closing Night" } }, descriptions: { en: { value: "single by Velvet Lark" } } } };
    const song = item({ P155: [{ id: "Q24" }], P156: [{ id: "Q25" }] }, "single by Velvet Lark");
    const after = '"Harbor Lights" came after the single "Opening Night".';
    const before = '"Harbor Lights" was followed by the single "Closing Night".';
    expect(factsFromEntity(song, labels, t, box("| prev_title = [[Opening Night (song)|Opening Night]]\n| next_title = \"[[Closing Night]]\""))).toEqual([after, before]);
    // Another single on either side, and none named
    expect(factsFromEntity(song, labels, t, box("| prev_title = [[Early Light]]\n| next_title = [[Closing Night]]"))).toEqual([before]);
    expect(factsFromEntity(song, labels, t, box("| prev_title = [[Opening Night]]\n| next_title = [[Late Tide]]"))).toEqual([after]);
    expect(factsFromEntity(song, labels, t, box("| genre = pop"))).toEqual([]);
    expect(factsFromEntity(song, labels, t, null)).toEqual([]);
    expect(factsFromEntity(song, labels, t)).toEqual([after, before]);
  });

  it("gives no year the infobox or the description contradicts", () => {
    const song = (description: string) => item({ P577: [{ time: "+1998-00-00T00:00:00Z" }] }, description);
    expect(factsFromEntity(song("single by Velvet Lark"), L, t, box("| released = {{Start date|1999|1|5}}"))).toEqual([]);
    expect(factsFromEntity(song("song by Velvet Lark, released in 1999"), L, t)).toEqual([]);
    expect(factsFromEntity(song("1998 single by Velvet Lark"), L, t, box("| released = 1998"))).toEqual(['"Harbor Lights" came out in 1998.']);
  });

  it("gives no year after the song's album came out: that is the single's", () => {
    const song = item({ P577: [{ time: "+1987-00-00T00:00:00Z" }] }, "song by Velvet Lark");
    expect(factsFromEntity(song, L, t, box("| released = 1987"), "1986")).toEqual([]);
    expect(factsFromEntity(song, L, t, box("| released = 1987"), "1987")).toEqual(['"Harbor Lights" came out in 1987.']);
    // MusicBrainz's year after the album's goes too
    const fromItem = { title: t, year: null, partOf: null, genres: ["dream pop"], albumYear: "1972" };
    expect(songItemFacts(fromItem, { year: "1973" }).dropYear).toBe(true);
    expect(songItemFacts(fromItem, { year: "1972" }).dropYear).toBe(false);
  });

  it("leaves out an origin the artist's own article gives as another place", () => {
    const band = { id: "Q2", labels: { en: { value: "Velvet Lark" } }, descriptions: { en: { value: "British rock band" } },
      claims: { P31: [claim({ id: "Q215380" })], P740: [claim({ id: "Q15" })], P571: [claim({ time: "+1975-00-00T00:00:00Z" })] } };
    const places = { Q15: { id: "Q15", labels: { en: { value: "Glasgow" } } } };
    const artistBox = (origin: string) => parseInfobox(`{{Infobox musical artist\n| origin = ${origin}\n}}`);
    expect(artistFactsFromEntity(band, places, artistBox("[[London]], England"))).toEqual(["Velvet Lark formed in 1975."]);
    expect(artistFactsFromEntity(band, places, artistBox("[[Glasgow]], Scotland"))).toEqual(["Velvet Lark formed in Glasgow in 1975."]);
    expect(artistFactsFromEntity(band, places)).toEqual(["Velvet Lark formed in Glasgow in 1975."]);
  });

  it("names every composer, or none when they don't fit a bubble", () => {
    const four = item({ P86: [{ id: "Q10" }, { id: "Q11" }, { id: "Q12" }, { id: "Q13" }] });
    expect(factsFromEntity(four, L, t)).toEqual(['"Harbor Lights" was composed by Ola Brandt, Mara Quill, Jane Doe and Sam Roe.']);
    const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`Q${30 + i}`, { id: `Q${30 + i}`, labels: { en: { value: `Composer Number ${i}` } } }]));
    expect(factsFromEntity(item({ P86: Object.keys(many).map((id) => ({ id })) }), many, t)).toEqual([]);
  });
});

describe("pickArtistOrGame (#256)", () => {
  it("picks none when a band and a game share the name", () => {
    const band = { id: "Q1", label: "Glass Comet", description: "Canadian rock band" };
    const game = { id: "Q2", label: "Glass Comet", description: "2008 video game" };
    expect(pickArtistOrGame([band, { id: "Q3", label: "Glass Comet", description: "album" }], "glass comet")?.id).toBe("Q1");
    expect(pickArtistOrGame([band, game], "glass comet")).toBeNull();
  });

  it("picks no tie-in game: a film by the same name came out first or the same year (#587)", () => {
    const film = { id: "Q4", label: "Paper Kite", description: "2010 American animated film" };
    const tieIn = { id: "Q5", label: "Paper Kite", description: "2010 video game" };
    expect(pickArtistOrGame([film, tieIn], "paper kite")).toBeNull();
    // The game first, a film years later: the game's name
    const game = { id: "Q6", label: "Star Orchard", description: "1993 video game" };
    const later = { id: "Q7", label: "Star Orchard", description: "2019 film directed by Sam Roe" };
    expect(pickArtistOrGame([game, later], "star orchard")?.id).toBe("Q6");
    // A band beside a film keeps its facts
    const band = { id: "Q8", label: "Moth Choir", description: "American indie band" };
    expect(pickArtistOrGame([band, { id: "Q9", label: "Moth Choir", description: "2001 film" }], "moth choir")?.id).toBe("Q8");
    // A franchise grown from the game, with no year, is not a work the game was based on
    const first = { id: "Q10", label: "Lantern Keep", description: "2004 video game" };
    const franchise = { id: "Q11", label: "Lantern Keep", description: "media franchise" };
    expect(pickArtistOrGame([first, franchise, { id: "Q12", label: "Lantern Keep", description: "2020 film" }], "lantern keep")?.id).toBe("Q10");
  });
});

describe("a place's or a team's item: never a song's reference", () => {
  const item = (...classes: string[]) => ({ id: "Q1", claims: { P31: classes.map((id) => ({ mainsnak: { datavalue: { value: { id } } } })) } });
  const labels = Object.fromEntries(
    [["Q90", "city"], ["Q91", "municipality of Ruritania"], ["Q92", "sovereign state"], ["Q93", "U.S. state"], ["Q94", "basketball team"],
      ["Q95", "fictional city"], ["Q96", "tourist destination"], ["Q134556", "single"], ["Q215380", "musical group"], ["Q97", "region"]]
      .map(([id, value]) => [id, { id, labels: { en: { value } } }])
  );

  it.each<[string, string[], string]>([
    ["a city", ["Q90"], "city"],
    ["a national class of town", ["Q96", "Q91"], "municipality of Ruritania"],
    ["a country", ["Q92"], "sovereign state"],
    ["a state", ["Q93"], "U.S. state"],
    ["a region", ["Q97"], "region"],
    ["a sports team", ["Q94"], "basketball team"],
  ])("tells %s", (_what, classes, label) => {
    expect(placeOrTeamFrom(item(...classes), labels)).toBe(label);
  });

  it("leaves out a fictional place, a song, a band and anything else", () => {
    expect(placeOrTeamFrom(item("Q95"), labels)).toBe("");
    expect(placeOrTeamFrom(item("Q134556"), labels)).toBe("");
    expect(placeOrTeamFrom(item("Q215380", "Q90"), labels)).toBe("");
    expect(placeOrTeamFrom(item("Q96"), labels)).toBe("");
    expect(placeOrTeamFrom(item(), labels)).toBe("");
  });
});
