import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real graph.ts runs against a temporary in-memory database (see test/memoryDb.ts).
vi.mock("@tauri-apps/plugin-sql", () => import("./test/memoryDb"));
vi.mock("./assets", () => ({ removeAssetsForNote: async () => {} }));

import { getDb } from "./db";
import {
  addToCanvas,
  canvasNoteIds,
  createCanvas,
  createEdge,
  deleteCanvas,
  deleteEdge,
  linkedNotes,
  listCanvases,
  listEdges,
  loadPositions,
  removeFromCanvas,
  renameCanvas,
  savePosition,
} from "./graph";
import { createNote, listNotes, softDeleteNote } from "./notes";
import { resetDb } from "./test/memoryDb";

let clock = new Date("2026-12-01T10:00:00Z").getTime();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock);
  await getDb();
  resetDb();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("canvases", () => {
  it("always has the Home canvas", async () => {
    expect(await listCanvases()).toEqual([{ id: "home", name: "Home" }]);
  });

  it("lists new canvases after Home, in the order they were made", async () => {
    const b = await createCanvas("Project B");
    vi.setSystemTime((clock += 1000));
    const a = await createCanvas("Project A");
    expect(await listCanvases()).toEqual([
      { id: "home", name: "Home" },
      { id: b, name: "Project B" },
      { id: a, name: "Project A" },
    ]);
  });

  it("renames a canvas", async () => {
    const id = await createCanvas("Draft");
    await renameCanvas(id, "Trip to Hangzhou");
    expect((await listCanvases()).find((c) => c.id === id)?.name).toBe("Trip to Hangzhou");
  });

  it("deleting a canvas removes its layout but never the notes", async () => {
    const note = await createNote("Keep me");
    const id = await createCanvas("Temporary");
    await addToCanvas(id, note.id, 10, 20);
    await addToCanvas("home", note.id, 30, 40);

    await deleteCanvas(id);

    expect((await listCanvases()).map((c) => c.id)).toEqual(["home"]);
    expect(await canvasNoteIds(id)).toEqual([]);
    expect(await loadPositions("home")).toEqual({ [note.id]: { x: 30, y: 40 } });
    expect((await listNotes()).map((n) => n.id)).toEqual([note.id]);
  });

  it("cannot delete the Home canvas", async () => {
    const note = await createNote("A");
    await addToCanvas("home", note.id, 1, 2);
    await deleteCanvas("home");
    expect(await listCanvases()).toEqual([{ id: "home", name: "Home" }]);
    expect(await canvasNoteIds("home")).toEqual([note.id]);
  });
});

describe("cards on a canvas", () => {
  it("remembers where a card was put, separately for each canvas", async () => {
    const note = await createNote("A");
    const other = await createCanvas("Other");
    await savePosition("home", note.id, 100, 200);
    await savePosition(other, note.id, -5, 7.5);
    expect(await loadPositions("home")).toEqual({ [note.id]: { x: 100, y: 200 } });
    expect(await loadPositions(other)).toEqual({ [note.id]: { x: -5, y: 7.5 } });
  });

  it("moving a card updates its place instead of adding a second one", async () => {
    const note = await createNote("A");
    await savePosition("home", note.id, 1, 1);
    await savePosition("home", note.id, 50, 60);
    expect(await canvasNoteIds("home")).toEqual([note.id]);
    expect(await loadPositions("home")).toEqual({ [note.id]: { x: 50, y: 60 } });
  });

  it("adds and removes a note on a canvas without touching other canvases", async () => {
    const a = await createNote("A");
    const b = await createNote("B");
    const id = await createCanvas("Project");
    await addToCanvas(id, a.id, 0, 0);
    await addToCanvas(id, b.id, 0, 0);
    await addToCanvas("home", a.id, 0, 0);

    await removeFromCanvas(id, a.id);

    expect(await canvasNoteIds(id)).toEqual([b.id]);
    expect(await canvasNoteIds("home")).toEqual([a.id]);
  });
});

describe("links between notes", () => {
  it("stores a link once, whichever direction it was made in", async () => {
    const a = await createNote("A");
    const b = await createNote("B");
    await createEdge(a.id, b.id);
    await createEdge(b.id, a.id);
    const edges = await listEdges();
    expect(edges).toHaveLength(1);
    expect(edges[0].node_a < edges[0].node_b).toBe(true);
  });

  it("does not link a note to itself", async () => {
    const a = await createNote("A");
    await createEdge(a.id, a.id);
    expect(await listEdges()).toEqual([]);
  });

  it("shows a link from both notes, sorted by title", async () => {
    const tea = await createNote("Tea");
    const oolong = await createNote("oolong");
    const black = await createNote("Black tea");
    await createEdge(tea.id, oolong.id);
    await createEdge(black.id, tea.id);

    expect((await linkedNotes(tea.id)).map((l) => l.title)).toEqual(["Black tea", "oolong"]);
    expect((await linkedNotes(oolong.id)).map((l) => l.title)).toEqual(["Tea"]);
    expect((await linkedNotes(black.id)).map((l) => l.title)).toEqual(["Tea"]);
  });

  it("hides links to notes in the Trash", async () => {
    const a = await createNote("A");
    const b = await createNote("B");
    await createEdge(a.id, b.id);
    await softDeleteNote(b.id);
    expect(await linkedNotes(a.id)).toEqual([]);
    expect(await listEdges()).toHaveLength(1); // kept, so it comes back on Restore
  });

  it("removes a link", async () => {
    const a = await createNote("A");
    const b = await createNote("B");
    await createEdge(a.id, b.id);
    const [link] = await linkedNotes(a.id);
    await deleteEdge(link.edge_id);
    expect(await linkedNotes(a.id)).toEqual([]);
    expect(await linkedNotes(b.id)).toEqual([]);
  });
});
