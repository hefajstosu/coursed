import { describe, expect, it } from "vitest";
import { ingestBatchSchema, ingestLookupSchema } from "./ingest";

const course = { title: "Excel od podstaw", priceModel: "297 zł" };

describe("ingestBatchSchema", () => {
  it("defaults source to manual", () => {
    const r = ingestBatchSchema.parse({
      extractorVersion: "test",
      candidates: [{ url: "https://example.pl/kurs", course }],
    });
    expect(r.source).toBe("manual");
  });

  it("accepts ignored pages without course data", () => {
    const r = ingestBatchSchema.parse({
      extractorVersion: "test",
      source: "serp",
      candidates: [
        { url: "https://example.pl/blog", ignoreReason: "not_course" },
        { url: "https://example.pl/kurs", course },
      ],
    });
    expect("ignoreReason" in r.candidates[0]).toBe(true);
    expect("course" in r.candidates[1]).toBe(true);
  });

  it("rejects a candidate without course and without ignore reason", () => {
    const r = ingestBatchSchema.safeParse({
      extractorVersion: "test",
      candidates: [{ url: "https://example.pl/kurs" }],
    });
    expect(r.success).toBe(false);
  });

  it("rejects unknown source and ignore reason", () => {
    expect(
      ingestBatchSchema.safeParse({
        extractorVersion: "test",
        source: "udemy",
        candidates: [{ url: "https://example.pl/kurs", course }],
      }).success,
    ).toBe(false);
    expect(
      ingestBatchSchema.safeParse({
        extractorVersion: "test",
        candidates: [{ url: "https://example.pl/kurs", ignoreReason: "boring" }],
      }).success,
    ).toBe(false);
  });

  it("limits batch size to 50", () => {
    const candidates = Array.from({ length: 51 }, (_, i) => ({
      url: `https://example.pl/kurs-${i}`,
      course,
    }));
    expect(ingestBatchSchema.safeParse({ extractorVersion: "t", candidates }).success).toBe(false);
  });
});

describe("ingestLookupSchema", () => {
  it("accepts up to 500 urls", () => {
    const urls = Array.from({ length: 500 }, (_, i) => `https://example.pl/${i}`);
    expect(ingestLookupSchema.safeParse({ urls }).success).toBe(true);
    expect(ingestLookupSchema.safeParse({ urls: [...urls, "https://x.pl"] }).success).toBe(false);
    expect(ingestLookupSchema.safeParse({ urls: [] }).success).toBe(false);
  });
});

describe("ingestSignalsSchema", () => {
  it("normalises contact email and rejects garbage", async () => {
    const { ingestSignalsSchema } = await import("./ingest");
    expect(ingestSignalsSchema.parse({ contactEmail: " Kontakt@Kurs.PL " }).contactEmail).toBe(
      "kontakt@kurs.pl",
    );
    expect(ingestSignalsSchema.safeParse({ contactEmail: "nie-mail" }).success).toBe(false);
  });
});
