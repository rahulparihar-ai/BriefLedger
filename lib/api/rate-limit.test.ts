import { describe, expect, it } from "vitest";
import { consumeRateLimit } from "./rate-limit";

const from = (ip: string) => new Request("http://localhost", { headers: { "x-forwarded-for": ip } });

describe("consumeRateLimit", () => {
  it("limits one client", () => {
    for (let count = 0; count < 5; count += 1) expect(consumeRateLimit(from("198.51.100.1"), "client-test")).toBe(true);
    expect(consumeRateLimit(from("198.51.100.1"), "client-test")).toBe(false);
    expect(consumeRateLimit(from("198.51.100.2"), "client-test")).toBe(true);
  });

  it("caps one process even when forwarded addresses rotate", () => {
    for (let count = 0; count < 30; count += 1) expect(consumeRateLimit(from(`10.0.0.${count}`), "instance-test")).toBe(true);
    expect(consumeRateLimit(from("10.0.1.1"), "instance-test")).toBe(false);
  });
});
