import { beforeEach, describe, expect, it, vi } from "vitest";

// The real tags.ts runs against a temporary in-memory database (see test/memoryDb.ts).
vi.mock("@tauri-apps/plugin-sql", () => import("./test/memoryDb"));
vi.mock("./assets", () => ({ removeAssetsForNote: async () => {} }));

import { getDb } from "./db";
import { createNote, softDeleteNote } from "./notes";
import {
  addTagToNote,
  allTagNames,
  listTags,
  noteIdsWithTag,
  removeTagFromNote,
  tagsByNote,
  tagsForNote,
} from "./tags";
import { resetDb, rows } from "./test/memoryDb";

const names = async (noteId: string) => (await tagsForNote(noteId)).map((t) => t.name);

beforeEach(async () => {
  await getDb();
  resetDb();
});

describe("adding tags", () => {
  it("adds a tag to a note, without the # and the spaces around it", async () => {
    const n = await createNote("Tea");
    await addTagToNote(n.id, "  #oolong  ");
    expect(await names(n.id)).toEqual(["oolong"]);
  });

  it("ignores empty tags", async () => {
    const n = await createNote("Tea");
    await addTagToNote(n.id, "");
    await addTagToNote(n.id, "   ");
    await addTagToNote(n.id, "#");
    expect(await tagsForNote(n.id)).toEqual([]);
    expect(rows("SELECT * FROM tags")).toEqual([]);
  });

  it("treats Tea and tea as the same tag and keeps the first spelling", async () => {
    const a = await createNote("A");
    const b = await createNote("B");
    await addTagToNote(a.id, "Tea");
    await addTagToNote(b.id, "tea");
    expect(await names(b.id)).toEqual(["Tea"]);
    expect(rows("SELECT name FROM tags")).toEqual([{ name: "Tea" }]);
  });

  it("does not add the same tag twice to one note", async () => {
    const n = await createNote("A");
    await addTagToNote(n.id, "tea");
    await addTagToNote(n.id, "#Tea");
    expect(await names(n.id)).toEqual(["tea"]);
  });

  it("gives new tags colours in turn, starting again after five", async () => {
    const n = await createNote("A");
    for (const t of ["a", "b", "c", "d", "e", "f"]) await addTagToNote(n.id, t);
    const colors = (await tagsForNote(n.id)).map((t) => t.color);
    expect(new Set(colors.slice(0, 5)).size).toBe(5);
    expect(colors[5]).toBe(colors[0]);
    expect(colors.every((c) => /^#[0-9A-F]{6}$/i.test(c ?? ""))).toBe(true);
  });

  it("lists a note's tags in alphabetical order, ignoring case", async () => {
    const n = await createNote("A");
    for (const t of ["green", "Black", "oolong"]) await addTagToNote(n.id, t);
    expect(await names(n.id)).toEqual(["Black", "green", "oolong"]);
  });
});

describe("removing tags and filtering", () => {
  it("removes a tag from one note only", async () => {
    const a = await createNote("A");
    const b = await createNote("B");
    await addTagToNote(a.id, "tea");
    await addTagToNote(b.id, "tea");
    const [tag] = await tagsForNote(a.id);
    await removeTagFromNote(a.id, tag.id);
    expect(await tagsForNote(a.id)).toEqual([]);
    expect(await names(b.id)).toEqual(["tea"]);
  });

  it("finds all notes with a tag (for the tag filter)", async () => {
    const a = await createNote("A");
    const b = await createNote("B");
    await createNote("C");
    await addTagToNote(a.id, "tea");
    await addTagToNote(b.id, "tea");
    const [tag] = await tagsForNote(a.id);
    expect((await noteIdsWithTag(tag.id)).sort()).toEqual([a.id, b.id].sort());
  });
});

describe("tag lists", () => {
  it("counts the notes per tag and leaves out notes in the Trash", async () => {
    const a = await createNote("A");
    const b = await createNote("B");
    const c = await createNote("C");
    await addTagToNote(a.id, "tea");
    await addTagToNote(b.id, "tea");
    await addTagToNote(c.id, "tea");
    await addTagToNote(c.id, "only-in-trash");
    await softDeleteNote(c.id);

    expect((await listTags()).map(({ name, count }) => ({ name, count }))).toEqual([
      { name: "tea", count: 2 },
    ]);
    // The name stays known, so it can still be suggested while typing.
    expect(await allTagNames()).toEqual(["only-in-trash", "tea"]);
  });

  it("sorts all tag names alphabetically, ignoring case", async () => {
    const n = await createNote("A");
    for (const t of ["beta", "Alpha", "gamma"]) await addTagToNote(n.id, t);
    expect(await allTagNames()).toEqual(["Alpha", "beta", "gamma"]);
  });

  it("groups tags by note for the canvas cards, without notes in the Trash", async () => {
    const a = await createNote("A");
    const b = await createNote("B");
    const gone = await createNote("Gone");
    await addTagToNote(a.id, "tea");
    await addTagToNote(a.id, "Black");
    await addTagToNote(b.id, "tea");
    await addTagToNote(gone.id, "tea");
    await softDeleteNote(gone.id);

    const byNote = await tagsByNote();
    expect(Object.keys(byNote).sort()).toEqual([a.id, b.id].sort());
    expect(byNote[a.id].map((t) => t.name)).toEqual(["Black", "tea"]);
    expect(byNote[b.id]).toEqual([expect.objectContaining({ name: "tea" })]);
  });
});
