import { describe, expect, it } from "vitest";
import fixtures from "../../test/fixtures/canonical-urls.json";
import { canonicalizeUrl, urlDomain } from "./canonical-url";

describe("canonicalizeUrl", () => {
  it.each(fixtures.cases)("$name", ({ input, expected }) => {
    expect(canonicalizeUrl(input)).toBe(expected);
  });

  it("treats equivalent URLs as the same key", () => {
    const a = canonicalizeUrl("http://www.example.pl/kurs/?utm_campaign=x&afp=JAN");
    const b = canonicalizeUrl("https://example.pl/kurs#opinie");
    expect(a).toBe(b);
  });
});

describe("urlDomain", () => {
  it("returns host of a canonical url", () => {
    expect(urlDomain("https://kurs.example.pl/a")).toBe("kurs.example.pl");
  });
});
