process.env.SSL_ACCESS_TOKEN = "test-token";
process.env.SSL_STREAMER_NAME = "tester";

import { isPersonPage } from "./wikidata";

// Article items are whole entities: a long session keeps the newest 500, not every one it read (#632)
describe("article item cache", () => {
  const asked: string[] = [];
  beforeAll(() => {
    global.fetch = jest.fn(async (url: string | URL | Request) => {
      const title = new URL(String(url)).searchParams.get("titles");
      if (title) asked.push(title);
      return { ok: true, status: 200, json: async () => ({ entities: { Q1: { id: "Q1", claims: {} } } }) } as Response;
    }) as unknown as typeof fetch;
  });

  it("drops the oldest item past its cap and keeps the newest", async () => {
    for (let i = 0; i <= 500; i++) await isPersonPage(`Made-up page ${i}`);
    asked.length = 0;
    await isPersonPage("Made-up page 500");
    expect(asked).toEqual([]);
    await isPersonPage("Made-up page 0");
    expect(asked).toEqual(["Made-up page 0"]);
  });
});
