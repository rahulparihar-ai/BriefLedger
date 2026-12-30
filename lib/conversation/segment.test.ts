import { describe, expect, it } from "vitest";
import { segmentConversation } from "./segment";

describe("segmentConversation", () => {
  it("splits blank-line-separated messages and preserves the source text", () => {
    let nextId = 0;
    const messages = segmentConversation("Client: Need a booking site.\n\nClient: Launch in June.", "p1", 4, "2026-01-01T00:00:00.000Z", () => `m${++nextId}`);
    expect(messages).toHaveLength(2);
    expect(messages.map((message) => message.sequence)).toEqual([4, 5]);
    expect(messages.map((message) => message.id)).toEqual(["m1", "m2"]);
    expect(messages.map((message) => message.speaker)).toEqual(["Client", "Client"]);
    expect(messages[0]?.originalText).toBe("Client: Need a booking site.");
  });

  it("ignores empty chunks and labels an unlabeled message as Client", () => {
    const messages = segmentConversation("\n\nNeed a booking site.\n\n", "p1", 1, "2026-01-01T00:00:00.000Z", () => "stable-id");
    expect(messages).toHaveLength(1);
    expect(messages[0]?.speaker).toBe("Client");
    expect(messages[0]?.id).toBe("stable-id");
  });
});
