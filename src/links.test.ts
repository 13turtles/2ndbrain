import { beforeEach, describe, expect, it, vi } from "vitest";

// links.ts reaches the database and the edge table; both are replaced here.
const select = vi.fn();
const createEdge = vi.fn();

vi.mock("./db", () => ({ getDb: async () => ({ select }) }));
vi.mock("./graph", () => ({ createEdge: (...args: unknown[]) => createEdge(...args) }));

import { extractLinkTitles, findNoteIdByTitle, syncTextLinks } from "./links";

describe("extractLinkTitles", () => {
  it("finds every [[Title]] in a text", () => {
    expect(extractLinkTitles("See [[Oolong]] and [[Sencha]].")).toEqual(["Oolong", "Sencha"]);
  });

  it("returns each title once", () => {
    expect(extractLinkTitles("[[Tea]] then [[Tea]] again")).toEqual(["Tea"]);
  });

  it("trims spaces inside the brackets", () => {
    expect(extractLinkTitles("[[  Spaced out  ]]")).toEqual(["Spaced out"]);
  });

  it("ignores empty brackets and single brackets", () => {
    expect(extractLinkTitles("[[]] [[   ]] [single] text")).toEqual([]);
  });

  it("does not span lines", () => {
    expect(extractLinkTitles("[[broken\ntitle]]")).toEqual([]);
  });

  it("handles Chinese titles", () => {
    expect(extractLinkTitles("参见 [[龙井]] 和 [[乌龙]]")).toEqual(["龙井", "乌龙"]);
  });

  it("returns nothing for text without links", () => {
    expect(extractLinkTitles("no links here")).toEqual([]);
    expect(extractLinkTitles("")).toEqual([]);
  });
});

describe("findNoteIdByTitle", () => {
  beforeEach(() => select.mockReset());

  it("returns the id of the matching note", async () => {
    select.mockResolvedValueOnce([{ id: "abc" }]);
    expect(await findNoteIdByTitle("Oolong")).toBe("abc");
  });

  it("returns null when there is no match", async () => {
    select.mockResolvedValueOnce([]);
    expect(await findNoteIdByTitle("Nothing")).toBeNull();
  });
});

describe("syncTextLinks", () => {
  beforeEach(() => {
    select.mockReset();
    createEdge.mockReset();
  });

  it("creates an edge for every title that matches a note", async () => {
    select.mockResolvedValueOnce([{ id: "n2" }]).mockResolvedValueOnce([{ id: "n3" }]);
    const unresolved = await syncTextLinks("n1", "[[Oolong]] and [[Sencha]]");
    expect(createEdge).toHaveBeenCalledTimes(2);
    expect(createEdge).toHaveBeenNthCalledWith(1, "n1", "n2");
    expect(createEdge).toHaveBeenNthCalledWith(2, "n1", "n3");
    expect(unresolved).toEqual([]);
  });

  it("returns the titles that match no note, without creating edges for them", async () => {
    select.mockResolvedValueOnce([{ id: "n2" }]).mockResolvedValueOnce([]);
    const unresolved = await syncTextLinks("n1", "[[Known]] and [[Missing]]");
    expect(createEdge).toHaveBeenCalledTimes(1);
    expect(unresolved).toEqual(["Missing"]);
  });

  it("does nothing for text without links", async () => {
    expect(await syncTextLinks("n1", "plain text")).toEqual([]);
    expect(select).not.toHaveBeenCalled();
    expect(createEdge).not.toHaveBeenCalled();
  });
});
