import { describe, expect, it, vi } from "vitest";

// exporter.ts imports Tauri and the database at load time; neither is needed for toMarkdown.
vi.mock("./db", () => ({ getDb: async () => ({}) }));
vi.mock("@tauri-apps/api/path", () => ({ appDataDir: async () => "/tmp", join: async (...p: string[]) => p.join("/") }));
vi.mock("@tauri-apps/plugin-fs", () => ({}));
vi.mock("@tauri-apps/plugin-sql", () => ({ default: {} }));

import { toMarkdown } from "./exporter";

const noImages = () => null;
const text = (t: string, marks?: { type: string; attrs?: Record<string, unknown> }[]) => ({
  type: "text",
  text: t,
  marks,
});
const para = (...content: object[]) => ({ type: "paragraph", content });
const doc = (...content: object[]) => ({ type: "doc", content });

describe("toMarkdown: text", () => {
  it("writes plain paragraphs separated by a blank line", () => {
    const md = toMarkdown(doc(para(text("One")), para(text("Two"))), noImages);
    expect(md).toBe("One\n\nTwo");
  });

  it("applies bold, italic, strike and code", () => {
    const md = toMarkdown(
      doc(
        para(
          text("b", [{ type: "bold" }]),
          text(" "),
          text("i", [{ type: "italic" }]),
          text(" "),
          text("s", [{ type: "strike" }]),
          text(" "),
          text("c", [{ type: "code" }])
        )
      ),
      noImages
    );
    expect(md).toBe("**b** *i* ~~s~~ `c`");
  });

  it("writes headings with the right number of hashes", () => {
    const md = toMarkdown(
      doc({ type: "heading", attrs: { level: 2 }, content: [text("Title")] }),
      noImages
    );
    expect(md).toBe("## Title");
  });

  it("writes a hard break as two spaces and a newline", () => {
    const md = toMarkdown(doc(para(text("a"), { type: "hardBreak" }, text("b"))), noImages);
    expect(md).toBe("a  \nb");
  });
});

describe("toMarkdown: links", () => {
  it("writes a link mark as [text](address)", () => {
    const md = toMarkdown(
      doc(para(text("see "), text("the site", [{ type: "link", attrs: { href: "https://example.com" } }]))),
      noImages
    );
    expect(md).toBe("see [the site](https://example.com)");
  });

  it("keeps formatting inside a link", () => {
    const md = toMarkdown(
      doc(para(text("bold link", [{ type: "bold" }, { type: "link", attrs: { href: "https://example.com" } }]))),
      noImages
    );
    expect(md).toBe("[**bold link**](https://example.com)");
  });

  it("puts the link outside the formatting whatever the mark order", () => {
    const md = toMarkdown(
      doc(para(text("x", [{ type: "link", attrs: { href: "https://example.com" } }, { type: "italic" }]))),
      noImages
    );
    expect(md).toBe("[*x*](https://example.com)");
  });

  it("ignores a link mark without an address", () => {
    const md = toMarkdown(doc(para(text("plain", [{ type: "link", attrs: {} }]))), noImages);
    expect(md).toBe("plain");
  });

  it("writes a link card as a link, using the host when there is no title", () => {
    const md = toMarkdown(
      doc({ type: "linkCard", attrs: { url: "https://www.example.com/page", title: "" } }),
      noImages
    );
    expect(md).toBe("[example.com](https://www.example.com/page)");
  });

  it("uses the card title when there is one", () => {
    const md = toMarkdown(
      doc({ type: "linkCard", attrs: { url: "https://example.com", title: "My site" } }),
      noImages
    );
    expect(md).toBe("[My site](https://example.com)");
  });

  it("keeps [[note links]] as they are", () => {
    expect(toMarkdown(doc(para(text("see [[Oolong]]"))), noImages)).toBe("see [[Oolong]]");
  });
});

describe("toMarkdown: structure", () => {
  const item = (t: string) => ({ type: "listItem", content: [para(text(t))] });

  it("writes bullet lists", () => {
    const md = toMarkdown(doc({ type: "bulletList", content: [item("a"), item("b")] }), noImages);
    expect(md).toBe("- a\n- b");
  });

  it("writes numbered lists from their start number", () => {
    const md = toMarkdown(
      doc({ type: "orderedList", attrs: { start: 3 }, content: [item("a"), item("b")] }),
      noImages
    );
    expect(md).toBe("3. a\n4. b");
  });

  it("writes quotes with a > on every line", () => {
    const md = toMarkdown(doc({ type: "blockquote", content: [para(text("wise")), para(text("words"))] }), noImages);
    expect(md).toBe("> wise\n> \n> words");
  });

  it("writes code blocks with the language", () => {
    const md = toMarkdown(
      doc({ type: "codeBlock", attrs: { language: "ts" }, content: [{ type: "text", text: "const a = 1;" }] }),
      noImages
    );
    expect(md).toBe("```ts\nconst a = 1;\n```");
  });

  it("writes a divider", () => {
    expect(toMarkdown(doc({ type: "horizontalRule" }), noImages)).toBe("---");
  });

  it("returns an empty string for an empty document", () => {
    expect(toMarkdown({ type: "doc" }, noImages)).toBe("");
  });
});

describe("toMarkdown: images", () => {
  it("links an image to its exported file", () => {
    const md = toMarkdown(
      doc({ type: "image", attrs: { assetId: "a1" } }),
      (id) => (id === "a1" ? "images/a1.png" : null)
    );
    expect(md).toBe("![](images/a1.png)");
  });

  it("skips an image whose file is unknown", () => {
    expect(toMarkdown(doc({ type: "image", attrs: { assetId: "gone" } }), noImages)).toBe("");
  });
});
