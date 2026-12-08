const created: unknown[] = [];
jest.mock("@anthropic-ai/sdk", () => ({
  __esModule: true,
  default: class {
    constructor(options: unknown) {
      created.push(options);
    }
    messages = { create: async () => ({ content: [{ type: "text", text: "A caption." }] }) };
  },
}));
jest.mock("./config", () => ({
  config: { aiProvider: "anthropic", anthropicApiKey: "test-key", anthropicModel: "test-model", anthropicTimeoutMs: 30000 },
}));

import { askAI } from "./ai-client";

describe("Anthropic client", () => {
  it("waits as long as the other hosted AIs, not the SDK's 10 minutes three times over", async () => {
    const { text } = await askAI("A reference.", { key: null, obsolete: () => false, waitedForLoad: () => undefined });
    expect(text).toBe("A caption.");
    expect(created).toEqual([{ apiKey: "test-key", timeout: 30000, maxRetries: 1 }]);
  });
});
