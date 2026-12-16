import { describe, expect, it } from "vitest";
import { art14Deadline, courseDomainWhere } from "./creator-sites";

describe("art14Deadline", () => {
  it("is one calendar month after the data was obtained", () => {
    expect(art14Deadline(new Date("2026-12-16T10:00:00Z")).toISOString()).toBe(
      "2027-01-16T10:00:00.000Z",
    );
  });
});

describe("courseDomainWhere", () => {
  it("matches the bare domain, paths, queries and ports but not look-alike hosts", () => {
    const where = courseDomainWhere("kurs.pl");
    const conds = where.OR!.map((c) => c.canonicalUrl);
    expect(conds).toContainEqual("https://kurs.pl");
    expect(conds).toContainEqual({ startsWith: "https://kurs.pl/" });
    // https://kurs.pl.evil.com nie może pasować — dlatego zawsze z separatorem
    expect(conds).not.toContainEqual({ startsWith: "https://kurs.pl" });
  });
});
