process.env.SSL_ACCESS_TOKEN = "test-token";
process.env.SSL_STREAMER_NAME = "tester";


import { classicalPace, workItems } from "./wikidata";

// Wikidata's full-text search is rate-limited hard: classical lookups go out one pace apart, however many wait
describe("classical lookups' pace", () => {
  const sentAt: number[] = [];
  beforeAll(() => {
    global.fetch = jest.fn(async () => {
      sentAt.push(Date.now());
      return { ok: true, status: 200, json: async () => ({ entities: {} }) } as Response;
    }) as unknown as typeof fetch;
  });
  afterAll(() => {
    classicalPace.ms = 0;
  });

  it("keeps calls that wait at the same time a pace apart", async () => {
    classicalPace.ms = 60;
    await workItems(["Q1"]);
    sentAt.length = 0;
    await Promise.all([workItems(["Q2"]), workItems(["Q3"]), workItems(["Q4"])]);
    expect(sentAt).toHaveLength(3);
    // A little under the pace: timers fire a millisecond or two early or late
    for (let i = 1; i < sentAt.length; i++) expect(sentAt[i] - sentAt[i - 1]).toBeGreaterThanOrEqual(50);
  });
});
