import { describe, expect, it, vi } from "vitest";

// Skonfigurowany, ale niedziałający Upstash (np. usunięta baza → ENOTFOUND)
// nie może zamieniać akcji użytkownika w błąd 500.
vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://does-not-exist.upstash.io");
vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
vi.mock("@upstash/ratelimit", () => {
  class Ratelimit {
    static slidingWindow() {
      return {};
    }
    async limit(): Promise<never> {
      throw new TypeError("fetch failed");
    }
  }
  return { Ratelimit };
});
const { rateLimit } = await import("@/lib/rate-limit");

describe("rateLimit when Upstash is down", () => {
  it("falls back to in-memory buckets", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const config = { limit: 1, windowMs: 60_000 };
    expect(await rateLimit("down:a", config)).toMatchObject({ ok: true, remaining: 0 });
    expect(await rateLimit("down:a", config)).toMatchObject({ ok: false });
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});
