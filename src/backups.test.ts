import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";

// Backups are tested with:
// - the real database code, on a temporary in-memory database (test/memoryDb.ts),
// - a pretend file system (test/fakeFs.ts), so no real files are written,
// - a pretend backupTo() that only "writes" a zip into that pretend file system
//   (the real backupTo is tested in exporter.files.test.ts).
vi.mock("@tauri-apps/plugin-sql", () => import("./test/memoryDb"));
vi.mock("@tauri-apps/plugin-fs", () => import("./test/fakeFs"));
vi.mock("@tauri-apps/api/path", () => import("./test/fakeFs"));
vi.mock("./assets", () => ({ removeAssetsForNote: async () => {} }));

const backupTo = vi.fn(async (path: string) => void files.set(path, bytes("zip")));
vi.mock("./exporter", () => ({ backupTo: (path: string) => backupTo(path) }));

import { autoBackupIfDue, autoBackupInfo, restoreFrom } from "./backups";
import { getDb } from "./db";
import { linkedNotes } from "./graph";
import { createNote, listNotes, listTrash, searchNotes, softDeleteNote } from "./notes";
import { tagsForNote } from "./tags";
import { bytes, dirs, files, resetFs, textOf } from "./test/fakeFs";
import { closeCalls, provideDatabase, resetDb, rows } from "./test/memoryDb";

const AUTO = "/data/auto-backups";
const SAFETY = "/data/safety-backups";
const inDir = (dir: string) =>
  [...files.keys()].filter((f) => f.startsWith(dir + "/")).map((f) => f.slice(dir.length + 1)).sort();

// Midday local time on 1 December 2026, so "today" is 2026-12-01 in every time zone.
const TODAY = new Date(2026, 11, 1, 12, 0, 0);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(TODAY);
  resetFs();
  backupTo.mockClear();
  await getDb();
  resetDb();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("automatic daily backup", () => {
  it("makes no backup while there are no notes", async () => {
    await autoBackupIfDue();
    expect(backupTo).not.toHaveBeenCalled();
    expect(inDir(AUTO)).toEqual([]);
  });

  it("makes today's backup in the auto-backups folder", async () => {
    await createNote("First note");
    await autoBackupIfDue();
    expect(backupTo).toHaveBeenCalledWith(`${AUTO}/auto-2026-12-01.zip`);
    expect(inDir(AUTO)).toEqual(["auto-2026-12-01.zip"]);
  });

  it("counts notes in the Trash too (they are still data worth keeping)", async () => {
    const n = await createNote("Deleted, but not forever");
    await softDeleteNote(n.id);
    await autoBackupIfDue();
    expect(inDir(AUTO)).toEqual(["auto-2026-12-01.zip"]);
  });

  it("makes only one backup per day, however often the app is opened", async () => {
    await createNote("A");
    await autoBackupIfDue();
    await autoBackupIfDue();
    await autoBackupIfDue();
    expect(backupTo).toHaveBeenCalledTimes(1);
  });

  it("makes a new backup on the next day", async () => {
    await createNote("A");
    await autoBackupIfDue();
    vi.setSystemTime(new Date(2026, 11, 2, 9, 0, 0));
    await autoBackupIfDue();
    expect(inDir(AUTO)).toEqual(["auto-2026-12-01.zip", "auto-2026-12-02.zip"]);
  });

  it("keeps only the newest 7 backups", async () => {
    await createNote("A");
    for (let day = 20; day <= 26; day++) files.set(`${AUTO}/auto-2026-11-${day}.zip`, bytes("old"));
    dirs.add(AUTO);

    await autoBackupIfDue();

    expect(inDir(AUTO)).toEqual([
      "auto-2026-11-21.zip",
      "auto-2026-11-22.zip",
      "auto-2026-11-23.zip",
      "auto-2026-11-24.zip",
      "auto-2026-11-25.zip",
      "auto-2026-11-26.zip",
      "auto-2026-12-01.zip",
    ]);
  });

  it("never deletes other files in the backup folder", async () => {
    await createNote("A");
    for (let day = 20; day <= 28; day++) files.set(`${AUTO}/auto-2026-11-${day}.zip`, bytes("old"));
    files.set(`${AUTO}/my-own-backup.zip`, bytes("mine"));
    files.set(`${AUTO}/notes.txt`, bytes("mine"));
    dirs.add(AUTO);

    await autoBackupIfDue();

    expect(inDir(AUTO)).toContain("my-own-backup.zip");
    expect(inDir(AUTO)).toContain("notes.txt");
    expect(inDir(AUTO).filter((f) => f.startsWith("auto-"))).toHaveLength(7);
  });

  it("does not crash the app when the backup fails", async () => {
    await createNote("A");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    backupTo.mockRejectedValueOnce(new Error("disk full"));

    await expect(autoBackupIfDue()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith("Automatic backup failed", expect.any(Error));
    expect(inDir(AUTO)).toEqual([]);
  });
});

describe("backup info on the Data page", () => {
  it("creates the folder and reports no backups yet", async () => {
    expect(await autoBackupInfo()).toEqual({ dir: AUTO, last: null, count: 0 });
    expect(dirs.has(AUTO)).toBe(true);
  });

  it("reports the date of the newest backup and how many there are", async () => {
    dirs.add(AUTO);
    files.set(`${AUTO}/auto-2026-11-29.zip`, bytes("x"));
    files.set(`${AUTO}/auto-2026-11-30.zip`, bytes("x"));
    files.set(`${AUTO}/unrelated.zip`, bytes("x"));
    expect(await autoBackupInfo()).toEqual({ dir: AUTO, last: "2026-11-30", count: 2 });
  });
});

/* ---------- Restore ---------- */

const ZIP = "/in/backup.zip";
const TMP_DB = "sqlite:restore-tmp.db";

// The tables of a backup database (as an older app version might have made them).
const BACKUP_TABLES = `
  CREATE TABLE nodes (id TEXT PRIMARY KEY, type TEXT, title TEXT, content TEXT, plain_text TEXT,
    date_start TEXT, date_end TEXT, created_at INTEGER, updated_at INTEGER, deleted_at INTEGER);
  CREATE TABLE edges (id TEXT PRIMARY KEY, node_a TEXT, node_b TEXT, kind TEXT, created_at INTEGER);
  CREATE TABLE tags (id TEXT PRIMARY KEY, name TEXT, color TEXT, parent_id TEXT);
  CREATE TABLE node_tags (node_id TEXT, tag_id TEXT);
  CREATE TABLE assets (id TEXT PRIMARY KEY, node_id TEXT, path TEXT, thumb_path TEXT, mime TEXT,
    width INTEGER, height INTEGER, hash TEXT);
  CREATE TABLE positions (node_id TEXT, view_id TEXT, x REAL, y REAL);
`;

// A backup with two notes (one of them in the Trash), a tag, a link, a canvas
// position and an image. It has no canvases table, like the oldest backups.
const BACKUP_ROWS = `
  INSERT INTO nodes VALUES ('n1', 'note', 'Pu-erh', '{}', 'Aged pu-erh from Yunnan', NULL, NULL, 1, 2, NULL);
  INSERT INTO nodes VALUES ('n2', 'note', 'Old draft', '{}', 'draft', NULL, NULL, 1, 1, 5);
  INSERT INTO tags VALUES ('t1', 'tea', '#FF4C00', NULL);
  INSERT INTO node_tags VALUES ('n1', 't1');
  INSERT INTO edges VALUES ('e1', 'n1', 'n2', 'related', 1);
  INSERT INTO assets VALUES ('a1', 'n1', 'originals/h1.png', 'thumbs/h1.webp', 'image/png', 10, 10, 'h1');
  INSERT INTO positions VALUES ('n1', 'home', 5, 6);
`;

function backupZip(entries: Record<string, Uint8Array> = {}) {
  files.set(
    ZIP,
    zipSync({
      "2ndbrain.db": bytes("backup database bytes"),
      "README.txt": strToU8("2ndBrain backup"),
      "assets/originals/h1.png": bytes("PNG"),
      "assets/thumbs/h1.webp": bytes("WEBP"),
      ...entries,
    })
  );
}

describe("restore from a backup", () => {
  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await createNote("Current note, to be replaced");
  });

  it("replaces all notes, tags, links, positions and images with the backup's", async () => {
    backupZip();
    provideDatabase(TMP_DB, BACKUP_TABLES + BACKUP_ROWS);

    const result = await restoreFrom(ZIP);

    expect(result).toMatchObject({ notes: 1, images: 2 });
    expect((await listNotes()).map((n) => n.title)).toEqual(["Pu-erh"]);
    expect((await listTrash()).map((n) => n.title)).toEqual(["Old draft"]);
    expect((await tagsForNote("n1")).map((t) => t.name)).toEqual(["tea"]);
    expect(rows("SELECT id FROM edges")).toEqual([{ id: "e1" }]);
    expect(rows("SELECT node_id, x, y FROM positions")).toEqual([{ node_id: "n1", x: 5, y: 6 }]);
    expect(textOf("/data/assets/originals/h1.png")).toBe("PNG");
    expect(textOf("/data/assets/thumbs/h1.webp")).toBe("WEBP");
  });

  it("makes restored notes searchable", async () => {
    backupZip();
    provideDatabase(TMP_DB, BACKUP_TABLES + BACKUP_ROWS);
    await restoreFrom(ZIP);
    expect((await searchNotes("Yunnan")).map((n) => n.id)).toEqual(["n1"]);
    expect(await searchNotes("Current")).toEqual([]);
  });

  it("keeps the Home canvas, also when the backup has no canvases table", async () => {
    backupZip();
    provideDatabase(TMP_DB, BACKUP_TABLES + BACKUP_ROWS);
    await restoreFrom(ZIP);
    expect(rows("SELECT id FROM canvases")).toEqual([{ id: "home" }]);
  });

  it("brings back links and canvases from the backup", async () => {
    backupZip();
    provideDatabase(
      TMP_DB,
      BACKUP_TABLES +
        BACKUP_ROWS +
        `CREATE TABLE canvases (id TEXT PRIMARY KEY, name TEXT, created_at INTEGER);
         INSERT INTO canvases VALUES ('home', 'Home', 0), ('c1', 'Trip', 3);`
    );
    await restoreFrom(ZIP);
    expect(rows("SELECT name FROM canvases ORDER BY created_at")).toEqual([
      { name: "Home" },
      { name: "Trip" },
    ]);
    expect(await linkedNotes("n1")).toEqual([]); // n2 is in the Trash, so the link is hidden
  });

  it("makes a safety backup first and keeps only the newest 5", async () => {
    for (let i = 1; i <= 5; i++) files.set(`${SAFETY}/before-restore-2026-11-0${i}.zip`, bytes("old"));
    dirs.add(SAFETY);
    backupZip();
    provideDatabase(TMP_DB, BACKUP_TABLES + BACKUP_ROWS);

    const { safety } = await restoreFrom(ZIP);

    expect(safety).toMatch(/^\/data\/safety-backups\/before-restore-2026-12-01T.*\.zip$/);
    expect(backupTo).toHaveBeenCalledWith(safety);
    expect(inDir(SAFETY)).toHaveLength(5);
    expect(inDir(SAFETY)).not.toContain("before-restore-2026-11-01.zip");
    expect(files.has(safety)).toBe(true);
  });

  it("closes the temporary database by its name, never all databases", async () => {
    backupZip();
    provideDatabase(TMP_DB, BACKUP_TABLES + BACKUP_ROWS);
    await restoreFrom(ZIP);
    expect(closeCalls).toEqual([TMP_DB]);
    expect(await listNotes()).toHaveLength(1); // the main database still works
  });

  it("writes the backup database to a temporary file and removes it afterwards", async () => {
    backupZip();
    provideDatabase(TMP_DB, BACKUP_TABLES + BACKUP_ROWS);
    const seen: string[] = [];
    const write = files.set.bind(files);
    vi.spyOn(files, "set").mockImplementation((path, data) => {
      seen.push(path);
      return write(path, data);
    });

    await restoreFrom(ZIP);

    expect(seen).toContain("/data/restore-tmp.db");
    expect(files.has("/data/restore-tmp.db")).toBe(false);
  });

  it("reports each step while it works", async () => {
    backupZip();
    provideDatabase(TMP_DB, BACKUP_TABLES + BACKUP_ROWS);
    const steps: string[] = [];
    await restoreFrom(ZIP, (label) => steps.push(label));
    expect(steps).toEqual([
      "read backup zip",
      "safety backup",
      "write temporary backup database",
      "open backup database",
      "read backup tables",
      "copy images",
      "replace database content",
    ]);
  });

  it("refuses a zip that is not a 2ndBrain backup, and changes nothing", async () => {
    files.set(ZIP, zipSync({ "holiday.jpg": bytes("JPG") }));
    await expect(restoreFrom(ZIP)).rejects.toThrow("not a 2ndBrain backup");
    expect((await listNotes()).map((n) => n.title)).toEqual(["Current note, to be replaced"]);
    expect(backupTo).not.toHaveBeenCalled();
  });

  it("refuses a backup with a dangerous file path, and changes nothing", async () => {
    backupZip({ "assets/../../evil.sh": bytes("rm -rf") });
    await expect(restoreFrom(ZIP)).rejects.toThrow("unsafe file path");
    expect((await listNotes()).map((n) => n.title)).toEqual(["Current note, to be replaced"]);
    expect([...files.keys()].some((f) => f.includes("evil"))).toBe(false);
  });

  it("refuses a backup without notes, and changes nothing", async () => {
    backupZip();
    provideDatabase(TMP_DB, BACKUP_TABLES);
    await expect(restoreFrom(ZIP)).rejects.toThrow("contains no notes");
    expect((await listNotes()).map((n) => n.title)).toEqual(["Current note, to be replaced"]);
    expect(closeCalls).toEqual([TMP_DB]); // cleaned up anyway
    expect(files.has("/data/restore-tmp.db")).toBe(false);
  });

  it("names the step that failed, and stops before changing anything", async () => {
    backupZip();
    provideDatabase(TMP_DB, BACKUP_TABLES + BACKUP_ROWS);
    backupTo.mockRejectedValueOnce(new Error("disk full"));
    await expect(restoreFrom(ZIP)).rejects.toThrow('Restore failed at "safety backup"');
    expect((await listNotes()).map((n) => n.title)).toEqual(["Current note, to be replaced"]);
  });

  it("reports an unreadable zip file", async () => {
    files.set(ZIP, bytes("this is not a zip"));
    await expect(restoreFrom(ZIP)).rejects.toThrow('Restore failed at "read backup zip"');
  });
});
