import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";

// The JSON export, the Markdown export and the backup zip, tested with the real
// database code (test/memoryDb.ts) and a pretend file system (test/fakeFs.ts).
// The Markdown conversion of single notes is tested in exporter.test.ts.
vi.mock("@tauri-apps/plugin-sql", () => import("./test/memoryDb"));
vi.mock("@tauri-apps/plugin-fs", () => import("./test/fakeFs"));
vi.mock("@tauri-apps/api/path", () => import("./test/fakeFs"));
vi.mock("./assets", () => ({ removeAssetsForNote: async () => {} }));

import { getDb } from "./db";
import { backupTo, exportJsonTo, exportMarkdownTo } from "./exporter";
import { createEdge } from "./graph";
import { createNote, setNoteDate, softDeleteNote, updateNote } from "./notes";
import { addTagToNote } from "./tags";
import { bytes, files, resetFs, setAppDataDir, textOf } from "./test/fakeFs";
import { onVacuumInto, resetDb } from "./test/memoryDb";

// Midday local time on 1 December 2026, so "today" is 2026-12-01 in every time zone.
const TODAY = new Date(2026, 11, 1, 12, 0, 0);
const ISO = TODAY.toISOString();
const OUT = "/out/2ndBrain export 2026-12-01";

// A note with text and optional images, saved the way the editor saves it.
async function note(title: string, text = "", imageIds: string[] = []) {
  const n = await createNote(title);
  const content = {
    type: "doc",
    content: [
      ...(text ? [{ type: "paragraph", content: [{ type: "text", text }] }] : []),
      ...imageIds.map((assetId) => ({ type: "image", attrs: { assetId } })),
    ],
  };
  await updateNote(n.id, { title, content: JSON.stringify(content), plain_text: text });
  return n;
}

// Registers an image in the database and, unless `missing`, puts its files on the pretend disk.
async function image(id: string, noteId: string, hash: string, missing = false) {
  const db = await getDb();
  await db.execute(
    "INSERT INTO assets (id, node_id, path, thumb_path, mime, hash) VALUES ($1, $2, $3, $4, 'image/png', $5)",
    [id, noteId, `originals/${hash}.png`, `thumbs/${hash}.webp`, hash]
  );
  if (!missing) {
    files.set(`/data/assets/originals/${hash}.png`, bytes(`PNG ${hash}`));
    files.set(`/data/assets/thumbs/${hash}.webp`, bytes(`WEBP ${hash}`));
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(TODAY);
  resetFs();
  await getDb();
  resetDb();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("JSON export", () => {
  it("writes every table, including notes in the Trash", async () => {
    const kept = await note("Kept");
    const trashed = await note("Trashed");
    await softDeleteNote(trashed.id);
    await addTagToNote(kept.id, "tea");

    await exportJsonTo("/out/notes.json");

    const json = JSON.parse(textOf("/out/notes.json"));
    expect(json).toMatchObject({ app: "2ndBrain", version: 1, exported_at: ISO });
    expect(Object.keys(json)).toEqual(
      expect.arrayContaining(["nodes", "edges", "tags", "node_tags", "assets", "positions", "canvases"])
    );
    expect(json.nodes.map((n: { title: string }) => n.title).sort()).toEqual(["Kept", "Trashed"]);
    expect(json.tags).toEqual([expect.objectContaining({ name: "tea" })]);
    expect(json.canvases).toEqual([{ id: "home", name: "Home", created_at: 0 }]);
  });
});

describe("Markdown export", () => {
  it("writes one file per note with title, date, tags, text, images and connections", async () => {
    const tea = await note("Tea", "Hello", ["img1"]);
    const other = await note("Other");
    await setNoteDate(tea.id, "2026-12-05");
    await addTagToNote(tea.id, "tea");
    await addTagToNote(tea.id, "green");
    await createEdge(tea.id, other.id);
    await image("img1", tea.id, "abc");

    const result = await exportMarkdownTo("/out");

    expect(result).toEqual({ notes: 2, images: 1, folder: OUT });
    expect(textOf(`${OUT}/Tea.md`)).toBe(
      [
        "---",
        'title: "Tea"',
        "date: 2026-12-05",
        'tags: ["tea", "green"]',
        `created: ${ISO}`,
        `updated: ${ISO}`,
        "---",
        "",
        "# Tea",
        "",
        "Hello",
        "",
        "![](images/abc.png)",
        "",
        "## Connections",
        "",
        "- [[Other]]",
        "",
      ].join("\n")
    );
    expect(textOf(`${OUT}/Other.md`)).toContain("- [[Tea]]");
    expect(textOf(`${OUT}/images/abc.png`)).toBe("PNG abc");
  });

  it("leaves out notes in the Trash, and links to them", async () => {
    const kept = await note("Kept");
    const gone = await note("Gone");
    await createEdge(kept.id, gone.id);
    await softDeleteNote(gone.id);

    const result = await exportMarkdownTo("/out");

    expect(result.notes).toBe(1);
    expect(files.has(`${OUT}/Gone.md`)).toBe(false);
    expect(textOf(`${OUT}/Kept.md`)).not.toContain("Connections");
  });

  it("gives notes with the same title different file names", async () => {
    await note("Tea");
    await note("tea");
    await note("Tea");
    await exportMarkdownTo("/out");
    const names = [...files.keys()].filter((f) => f.startsWith(OUT + "/")).sort();
    expect(names).toEqual([`${OUT}/Tea (3).md`, `${OUT}/Tea.md`, `${OUT}/tea (2).md`]);
  });

  it("replaces characters that cannot be in a file name, and names empty titles Untitled", async () => {
    await note('What? A/B: "x" #1');
    await note("");
    await exportMarkdownTo("/out");
    expect(files.has(`${OUT}/What- A-B- -x- -1.md`)).toBe(true);
    expect(textOf(`${OUT}/What- A-B- -x- -1.md`)).toContain('title: "What? A/B: \\"x\\" #1"');
    expect(textOf(`${OUT}/Untitled.md`)).toContain('title: "Untitled"');
    expect(textOf(`${OUT}/Untitled.md`)).not.toContain("# ");
  });

  it("links to the right file when two notes share a title", async () => {
    const a = await note("Tea");
    const b = await note("Tea");
    await createEdge(a.id, b.id);
    await exportMarkdownTo("/out");
    expect(textOf(`${OUT}/Tea.md`)).toContain("- [[Tea (2)]]");
    expect(textOf(`${OUT}/Tea (2).md`)).toContain("- [[Tea]]");
  });

  it("skips an image whose file is missing, without stopping the export", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const n = await note("Photos", "", ["ok", "lost"]);
    await image("ok", n.id, "good");
    await image("lost", n.id, "gone", true);

    const result = await exportMarkdownTo("/out");

    expect(result.notes).toBe(1);
    expect(textOf(`${OUT}/images/good.png`)).toBe("PNG good");
    expect(files.has(`${OUT}/images/gone.png`)).toBe(false);
    expect(error).toHaveBeenCalledWith("Image skipped:", "originals/gone.png", expect.any(Error));
  });

  it("exports a note whose content cannot be read as an empty note", async () => {
    const n = await createNote("Broken");
    await updateNote(n.id, { title: "Broken", content: "{not json", plain_text: "" });
    await exportMarkdownTo("/out");
    expect(textOf(`${OUT}/Broken.md`)).toMatch(/---\n\n# Broken\n\n\n$/);
  });

  it("makes no images folder when there are no images", async () => {
    await note("Plain", "Just text");
    const result = await exportMarkdownTo("/out");
    expect(result.images).toBe(0);
    expect([...files.keys()].some((f) => f.includes("/images/"))).toBe(false);
  });
});

describe("backup zip", () => {
  // Stands in for SQLite's VACUUM INTO: "copies" the database to the given path.
  const vacuumPaths: string[] = [];
  beforeEach(() => {
    vacuumPaths.length = 0;
    onVacuumInto((path) => {
      if (files.has(path)) throw new Error("output file already exists");
      vacuumPaths.push(path);
      files.set(path, bytes("database copy"));
    });
  });

  const zipAt = (path: string) => unzipSync(files.get(path)!);

  it("contains the database copy, a README and every image with its thumbnail", async () => {
    const n = await note("Photos", "", ["a", "b"]);
    await image("a", n.id, "h1");
    await image("b", n.id, "h2");

    await backupTo("/out/backup.zip");

    const zip = zipAt("/out/backup.zip");
    expect(Object.keys(zip).sort()).toEqual([
      "2ndbrain.db",
      "README.txt",
      "assets/originals/h1.png",
      "assets/originals/h2.png",
      "assets/thumbs/h1.webp",
      "assets/thumbs/h2.webp",
    ]);
    expect(strFromU8(zip["2ndbrain.db"])).toBe("database copy");
    expect(strFromU8(zip["README.txt"])).toContain("To restore:");
    expect(strFromU8(zip["assets/originals/h1.png"])).toBe("PNG h1");
  });

  it("removes the temporary database copy afterwards", async () => {
    await note("A");
    await backupTo("/out/backup.zip");
    expect(vacuumPaths).toEqual(["/data/backup-tmp.db"]);
    expect(files.has("/data/backup-tmp.db")).toBe(false);
  });

  it("removes a temporary copy left over from an earlier, interrupted backup", async () => {
    files.set("/data/backup-tmp.db", bytes("stale"));
    await backupTo("/out/backup.zip");
    expect(strFromU8(zipAt("/out/backup.zip")["2ndbrain.db"])).toBe("database copy");
  });

  it("skips image files that are missing on disk", async () => {
    const n = await note("Photos", "", ["a"]);
    await image("a", n.id, "gone", true);
    await backupTo("/out/backup.zip");
    expect(Object.keys(zipAt("/out/backup.zip")).sort()).toEqual(["2ndbrain.db", "README.txt"]);
  });

  it("works when the app folder's path contains an apostrophe", async () => {
    setAppDataDir("/Users/o'brien/data");
    await backupTo("/out/backup.zip");
    expect(vacuumPaths).toEqual(["/Users/o'brien/data/backup-tmp.db"]);
    expect(files.has("/out/backup.zip")).toBe(true);
  });
});
