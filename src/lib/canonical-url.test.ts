import { describe, expect, it } from "vitest";
import { canonicalizeUrl, urlDomain } from "./canonical-url";

describe("canonicalizeUrl", () => {
  it("forces https, lowercases host and strips www", () => {
    expect(canonicalizeUrl("http://WWW.Example.PL/Kurs")).toBe("https://example.pl/Kurs");
  });

  it("drops fragment, trailing slash and default port", () => {
    expect(canonicalizeUrl("https://example.pl:443/kurs/#cennik")).toBe("https://example.pl/kurs");
    expect(canonicalizeUrl("https://example.pl/")).toBe("https://example.pl");
  });

  it("keeps non-default ports", () => {
    expect(canonicalizeUrl("https://example.pl:8443/kurs")).toBe("https://example.pl:8443/kurs");
  });

  it("removes tracking and affiliate params, sorts the rest", () => {
    expect(
      canonicalizeUrl("https://example.pl/kurs?utm_source=fb&b=2&fbclid=x&a=1&ref=jan&UTM_Medium=c"),
    ).toBe("https://example.pl/kurs?a=1&b=2");
  });

  it("collapses duplicate slashes", () => {
    expect(canonicalizeUrl("https://example.pl//kursy///react/")).toBe("https://example.pl/kursy/react");
  });

  it("treats equivalent URLs as the same key", () => {
    const a = canonicalizeUrl("http://www.example.pl/kurs/?utm_campaign=x");
    const b = canonicalizeUrl("https://example.pl/kurs#opinie");
    expect(a).toBe(b);
  });

  it("rejects non-http input", () => {
    expect(canonicalizeUrl("mailto:jan@example.pl")).toBeNull();
    expect(canonicalizeUrl("javascript:alert(1)")).toBeNull();
    expect(canonicalizeUrl("not a url")).toBeNull();
  });
});

describe("urlDomain", () => {
  it("returns host of a canonical url", () => {
    expect(urlDomain("https://kurs.example.pl/a")).toBe("kurs.example.pl");
  });
});
