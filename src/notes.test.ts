import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real notes.ts runs against a temporary in-memory database (see test/memoryDb.ts).
vi.mock("@tauri-apps/plugin-sql", () => import("./test/memoryDb"));
// Image files are not part of these tests; only check that purging asks to remove them.
const removeAssetsForNote = vi.fn();
vi.mock("./assets", () => ({
  removeAssetsForNote: (id: string) => removeAssetsForNote(id),
}));

import { getDb } from "./db";
import {
  createNote,
  findDaily,
  listDated,
  listNotes,
  listTrash,
  purgeExpired,
  purgeNote,
  restoreNote,
  searchNotes,
  setNoteDate,
  softDeleteNote,
  updateNote,
} from "./notes";
import { resetDb, rows } from "./test/memoryDb";

const DAY = 24 * 60 * 60 * 1000;
const START = new Date("2026-12-01T10:00:00Z").getTime();

// Moves the clock, so notes get distinct, predictable timestamps.
let clock = START;
const tick = (ms = 1000) => vi.setSystemTime((clock += ms));

// Creates a note with text, the way the editor saves it.
async function note(title: string, text = "") {
  tick();
  const n = await createNote(title);
  if (text) {
    tick();
    await updateNote(n.id, { title, content: "{}", plain_text: text });
  }
  return n;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock = START;
  vi.setSystemTime(clock);
  await getDb(); // creates the tables on first use
  resetDb();
  removeAssetsForNote.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("creating and listing notes", () => {
  it("creates an empty note called Untitled by default", async () => {
    const n = await createNote();
    expect(n.title).toBe("Untitled");
    expect(n.plain_text).toBe("");
    expect(n.deleted_at).toBeNull();
    expect(await listNotes()).toEqual([n]);
  });

  it("can give a new note a date", async () => {
    const n = await createNote("Today", "2026-12-01");
    expect(n.date_start).toBe("2026-12-01");
  });

  it("lists the most recently changed note first", async () => {
    const a = await note("A");
    const b = await note("B");
    tick();
    await updateNote(a.id, { title: "A", content: "{}", plain_text: "edited" });
    expect((await listNotes()).map((n) => n.id)).toEqual([a.id, b.id]);
  });

  it("saves title and text", async () => {
    const n = await note("Old title");
    await updateNote(n.id, { title: "New title", content: '{"x":1}', plain_text: "body" });
    const [saved] = await listNotes();
    expect(saved).toMatchObject({ title: "New title", content: '{"x":1}', plain_text: "body" });
  });
});

describe("Trash", () => {
  it("moves a deleted note to the Trash, and Restore brings it back", async () => {
    const n = await note("Keep me");
    await softDeleteNote(n.id);
    expect(await listNotes()).toEqual([]);
    expect((await listTrash()).map((t) => t.id)).toEqual([n.id]);

    await restoreNote(n.id);
    expect((await listNotes()).map((t) => t.id)).toEqual([n.id]);
    expect(await listTrash()).toEqual([]);
  });

  it("Delete forever removes the note and everything that belongs to it", async () => {
    const gone = await note("Gone", "some text");
    const other = await note("Other");
    const third = await note("Third");
    const [a, b] = [gone.id, other.id].sort();
    const [c, d] = [other.id, third.id].sort();
    const db = await getDb();
    await db.execute("INSERT INTO edges (id, node_a, node_b, created_at) VALUES ('e1', $1, $2, 0)", [a, b]);
    await db.execute("INSERT INTO edges (id, node_a, node_b, created_at) VALUES ('e2', $1, $2, 0)", [c, d]);
    await db.execute("INSERT INTO node_tags (node_id, tag_id) VALUES ($1, 't1')", [gone.id]);
    await db.execute("INSERT INTO positions (node_id, view_id, x, y) VALUES ($1, 'home', 1, 2)", [gone.id]);

    await purgeNote(gone.id);

    expect(rows("SELECT id FROM nodes WHERE id = $1", gone.id)).toEqual([]);
    expect(rows("SELECT id FROM nodes_fts WHERE id = $1", gone.id)).toEqual([]);
    expect(rows("SELECT * FROM node_tags")).toEqual([]);
    expect(rows("SELECT * FROM positions")).toEqual([]);
    expect(rows("SELECT id FROM edges")).toEqual([{ id: "e2" }]); // the other link stays
    expect(removeAssetsForNote).toHaveBeenCalledWith(gone.id);
    expect((await listNotes()).map((n) => n.title).sort()).toEqual(["Other", "Third"]);
  });

  it("purges notes that have been in the Trash for more than 30 days, and only those", async () => {
    const old = await note("Old");
    const recent = await note("Recent");
    const alive = await note("Alive");
    await softDeleteNote(old.id);
    tick(2 * DAY);
    await softDeleteNote(recent.id);

    tick(29 * DAY); // old: 31 days in Trash, recent: 29 days
    await purgeExpired(30);

    expect((await listTrash()).map((n) => n.id)).toEqual([recent.id]);
    expect((await listNotes()).map((n) => n.id)).toEqual([alive.id]);
    expect(rows("SELECT id FROM nodes WHERE id = $1", old.id)).toEqual([]);
  });
});

describe("search", () => {
  beforeEach(async () => {
    await note("Oolong tasting", "Roasted oolong from Taiwan, second steep was best.");
    await note("你好世界", "今天喝了一杯绿茶。");
    await note("Shopping", "Buy 10% more rice, and \"good\" soy sauce.");
  });

  const titles = async (q: string) => (await searchNotes(q)).map((n) => n.title).sort();

  it("finds words of 3 or more characters, ignoring upper and lower case", async () => {
    expect(await titles("OOLONG")).toEqual(["Oolong tasting"]);
    expect(await titles("steep")).toEqual(["Oolong tasting"]);
  });

  it("finds parts of words, not only whole words", async () => {
    expect(await titles("aiwa")).toEqual(["Oolong tasting"]);
  });

  it("finds short Chinese words of one or two characters", async () => {
    expect(await titles("茶")).toEqual(["你好世界"]);
    expect(await titles("世界")).toEqual(["你好世界"]);
  });

  it("finds longer Chinese phrases", async () => {
    expect(await titles("一杯绿茶")).toEqual(["你好世界"]);
  });

  it("searches titles as well as text", async () => {
    expect(await titles("Shopping")).toEqual(["Shopping"]);
  });

  it("copes with quotes and % signs in the search", async () => {
    expect(await titles('"good"')).toEqual(["Shopping"]);
    expect(await titles("10%")).toEqual(["Shopping"]);
    await expect(searchNotes('"')).resolves.toBeInstanceOf(Array);
    await expect(searchNotes('a"b"c')).resolves.toEqual([]);
  });

  it("returns nothing when nothing matches", async () => {
    expect(await searchNotes("matcha")).toEqual([]);
    expect(await searchNotes("xz")).toEqual([]);
  });

  it("does not show notes from the Trash", async () => {
    const [hit] = await searchNotes("oolong");
    await softDeleteNote(hit.id);
    expect(await searchNotes("oolong")).toEqual([]);
    expect(await searchNotes("Ro")).toEqual([]); // short search ("Roasted"), too
  });

  it("finds a note by its new words after it was edited, not by the old ones", async () => {
    const [hit] = await searchNotes("oolong");
    await updateNote(hit.id, { title: "Green tea", content: "{}", plain_text: "Sencha today." });
    expect(await titles("sencha")).toEqual(["Green tea"]);
    expect(await searchNotes("oolong")).toEqual([]);
  });
});

describe("dates and today's note", () => {
  it("lists only notes with a date, oldest date first", async () => {
    const later = await createNote("Later", "2026-12-24");
    await note("No date");
    const sooner = await note("Sooner");
    await setNoteDate(sooner.id, "2026-12-03");
    expect((await listDated()).map((n) => n.id)).toEqual([sooner.id, later.id]);
  });

  it("removing a date takes the note off the calendar", async () => {
    const n = await createNote("Dated", "2026-12-05");
    await setNoteDate(n.id, null);
    expect(await listDated()).toEqual([]);
  });

  it("finds today's note by date and title", async () => {
    const daily = await createNote("Tuesday, 1 December 2026", "2026-12-01");
    await createNote("Meeting", "2026-12-01");
    expect((await findDaily("2026-12-01", "Tuesday, 1 December 2026"))?.id).toBe(daily.id);
  });

  it("does not find today's note when it was renamed or is in the Trash", async () => {
    const daily = await createNote("Tuesday, 1 December 2026", "2026-12-01");
    expect(await findDaily("2026-12-01", "Some other title")).toBeNull();
    await softDeleteNote(daily.id);
    expect(await findDaily("2026-12-01", "Tuesday, 1 December 2026")).toBeNull();
  });
});
