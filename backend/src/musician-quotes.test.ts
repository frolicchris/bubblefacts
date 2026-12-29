import { musicianQuotes } from "./musician-quotes";

const LEAD = `"Harbor Lights" is a song by American singer Mara Velden, written by Velden and Theo Brask and produced by Brask.`;
const article = (body: string, heading = "Background and recording") => `${LEAD}\n\n\n== ${heading} ==\n${body}`;
const texts = (full: string) => musicianQuotes(full, ["mara velden"], ["Harbor Lights", "mara velden"]).map((q) => q.text);

describe("musicianQuotes", () => {
  it("shows a maker's exact words with their full name", () => {
    expect(musicianQuotes(article(`Velden said, "I wrote the chorus on a broken piano in my aunt's garage."`), ["mara velden"], ["Harbor Lights"])).toEqual([
      { text: `Mara Velden: "I wrote the chorus on a broken piano in my aunt's garage."`, evidence: `Velden said, "I wrote the chorus on a broken piano in my aunt's garage."` },
    ]);
  });

  it("knows a speaker named after the quote, by role, or as she in the next sentence", () => {
    expect(texts(article(`"We recorded the drums in a stairwell at night," Brask said.`))).toEqual([`Theo Brask: "We recorded the drums in a stairwell at night."`]);
    expect(texts(article(`Producer Theo Brask later recalled: "We recorded the drums in a stairwell at night."`))).toEqual([`Theo Brask: "We recorded the drums in a stairwell at night."`]);
    expect(texts(article(`Velden wrote the song in one evening. She explained, "I wrote the chorus on a broken piano."`))).toEqual([`Mara Velden: "I wrote the chorus on a broken piano."`]);
  });

  it("isn't confused by a place that ends the sentence before a surname", () => {
    expect(texts(article(`The band began in Montreal. Velden toured there for years. Velden said, "I wrote the chorus on a broken piano."`))).toEqual([`Mara Velden: "I wrote the chorus on a broken piano."`]);
  });

  it("knows a speaker from the clause or sentence just before", () => {
    const shown = [`Mara Velden: "I wrote the chorus on a broken piano."`];
    expect(texts(article(`According to singer Mara Velden, it began as a joke; she explained, "I wrote the chorus on a broken piano."`))).toEqual(shown);
    expect(texts(article(`For Velden, the song was a change of mood: "I wrote the chorus on a broken piano," she told Some Magazine.`))).toEqual(shown);
  });

  it("leaves out a quote when the speaker isn't sure", () => {
    // An interviewer quoting somebody else
    expect(texts(article(`Lena Ostrow wrote that Velden startled herself, and quotes Velden saying: "I wrote the chorus on a broken piano."`))).toEqual([]);
    // A critic, and a stranger to the song
    expect(texts(article(`Pia Holt of Some Magazine said, "I love how the chorus melody climbs over the piano."`))).toEqual([]);
    expect(texts(article(`Jon Tarrow said, "I played the song at my wedding on a small piano."`))).toEqual([]);
    // Two of the same surname
    expect(texts(`${LEAD} Its strings were arranged by Ida Velden.\n\n== Writing ==\nVelden said, "I wrote the chorus on a broken piano."`)).toEqual([]);
    // Nobody named
    expect(texts(article(`She said, "I wrote the chorus on a broken piano."`))).toEqual([]);
    // Marks that don't pair up
    expect(texts(article(`The "Harbor demo came first. Velden said, "I wrote the chorus on a broken piano."`))).toEqual([]);
  });

  it("doesn't take a song title for somebody's words", () => {
    expect(texts(article(`Velden wrote "The Last Song I'm Playing for You" in the studio.`))).toEqual([]);
  });

  it("leaves out lyrics and sections about reviews, videos and covers", () => {
    expect(texts(article(`Velden said, "I sing the harbor song / You play the piano wrong"`))).toEqual([]);
    for (const heading of ["Critical reception", "Music video", "Cover versions", "Live performances"]) {
      expect(texts(article(`Velden said, "I wrote the chorus on a broken piano."`, heading))).toEqual([]);
    }
  });

  it("leaves out words that aren't for every audience", () => {
    for (const words of ["I was so fucking tired when we recorded it that night.", "I was stoned when I wrote the whole song that night.", "I hate how the song turned out in the studio."]) {
      expect(texts(article(`Velden said, "${words}"`))).toEqual([]);
    }
  });

  it("shows whole sentences only, never one that leans on what was cut", () => {
    const long = "It took us eleven weeks, four studios, two flooded basements and one very patient neighbor before anybody in the band agreed that the thing we had was finished.";
    expect(texts(article(`Velden said, "${long} He played it on my piano."`))).toEqual([]);
    expect(texts(article(`Velden said, "${long} I sang 'Harbor Lights' in one take."`))).toEqual([`Mara Velden: "I sang 'Harbor Lights' in one take."`]);
    expect(texts(article(`Velden said, "I wrote the chorus ... on a broken piano."`))).toEqual([]);
    for (const t of texts(article(`Velden said, "I wrote the chorus on a broken piano. ${long}"`))) expect(t.length).toBeLessThanOrEqual(160);
  });

  it("leaves out words that point at something the bubble doesn't show", () => {
    for (const words of ["I didn't want to sing like that my whole life.", "I had seen the movie, and the riff stuck with me.", "I actually tried to find another [title] for the song.", "I came out of it angry, and I wrote a song.", "I wrote the song about six months ago."]) {
      expect(texts(article(`Velden said, "${words}"`))).toEqual([]);
    }
  });

  it("marks a quote that starts mid-sentence", () => {
    expect(texts(article(`Velden has said that "it was the first song we recorded in the new studio."`))).toEqual([`Mara Velden: "...it was the first song we recorded in the new studio."`]);
  });
});
