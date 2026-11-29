import { describe, expect, it } from "vitest";
import { hostOf, normalizeUrl } from "./LinkCard";

describe("normalizeUrl", () => {
  it("keeps a full https address", () => {
    expect(normalizeUrl("https://example.com/page")).toBe("https://example.com/page");
  });

  it("keeps a plain http address", () => {
    expect(normalizeUrl("http://example.com")).toBe("http://example.com/");
  });

  it("adds https:// to a bare domain", () => {
    expect(normalizeUrl("example.com")).toBe("https://example.com/");
    expect(normalizeUrl("www.example.com/a/b")).toBe("https://www.example.com/a/b");
  });

  it("trims surrounding spaces", () => {
    expect(normalizeUrl("  https://example.com  ")).toBe("https://example.com/");
  });

  it("requires a scheme when asked (used for pasted text)", () => {
    expect(normalizeUrl("example.com", true)).toBeNull();
    expect(normalizeUrl("https://example.com", true)).toBe("https://example.com/");
  });

  it("rejects text that is not a single address", () => {
    expect(normalizeUrl("")).toBeNull();
    expect(normalizeUrl("   ")).toBeNull();
    expect(normalizeUrl("hello world")).toBeNull();
    expect(normalizeUrl("see https://example.com")).toBeNull();
    expect(normalizeUrl("just-a-word")).toBeNull();
  });

  it("rejects schemes other than http and https", () => {
    expect(normalizeUrl("ftp://example.com")).toBeNull();
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeUrl("file:///etc/passwd")).toBeNull();
  });

  it("keeps query strings and fragments", () => {
    expect(normalizeUrl("https://example.com/p?a=1&b=2#top")).toBe(
      "https://example.com/p?a=1&b=2#top"
    );
  });
});

describe("hostOf", () => {
  it("returns the host without www.", () => {
    expect(hostOf("https://www.example.com/page")).toBe("example.com");
  });

  it("keeps other subdomains", () => {
    expect(hostOf("https://docs.example.com")).toBe("docs.example.com");
  });

  it("falls back to the input when it is not a valid address", () => {
    expect(hostOf("not a url")).toBe("not a url");
  });
});
