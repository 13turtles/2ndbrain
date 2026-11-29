import { appDataDir, join } from "@tauri-apps/api/path";
import * as fs from "@tauri-apps/plugin-fs";
import Database from "@tauri-apps/plugin-sql";
import { unzipSync } from "fflate";
import { getDb } from "./db";
import { todayIso } from "./dates";
import { backupTo } from "./exporter";

/* ---------- Automatic + safety backups ---------- */

const AUTO_DIR = "auto-backups";
const SAFETY_DIR = "safety-backups";
const AUTO_KEEP = 7;
const SAFETY_KEEP = 5;

async function ensureDir(name: string): Promise<string> {
  const dir = await join(await appDataDir(), name);
  if (!(await fs.exists(dir))) await fs.mkdir(dir, { recursive: true });
  return dir;
}

async function listBackups(name: string, prefix: string): Promise<string[]> {
  const dir = await ensureDir(name);
  const entries = await fs.readDir(dir);
  return entries
    .map((e) => e.name)
    .filter((n) => n.startsWith(prefix) && n.endsWith(".zip"))
    .sort(); // file names contain the date, so sorted = oldest first
}

// Keeps only the newest `keep` backups with this prefix.
async function trimOld(name: string, prefix: string, keep: number) {
  const dir = await ensureDir(name);
  const files = await listBackups(name, prefix);
  for (const f of files.slice(0, Math.max(0, files.length - keep))) {
    await fs.remove(await join(dir, f));
  }
}

export type BackupInfo = { dir: string; last: string | null; count: number };

export async function autoBackupInfo(): Promise<BackupInfo> {
  const dir = await ensureDir(AUTO_DIR);
  const files = await listBackups(AUTO_DIR, "auto-");
  const last = files.length
    ? files[files.length - 1].slice("auto-".length, -".zip".length)
    : null;
  return { dir, last, count: files.length };
}

// Called at app start: one automatic backup per day, the newest 7 are kept.
export async function autoBackupIfDue(): Promise<void> {
  try {
    const db = await getDb();
    const n = await db.select<{ c: number }[]>(
      "SELECT COUNT(*) AS c FROM nodes WHERE type = 'note'"
    );
    if (!n[0]?.c) return;
    const info = await autoBackupInfo();
    const today = todayIso();
    if (info.last === today) return;
    await backupTo(await join(info.dir, `auto-${today}.zip`));
    await trimOld(AUTO_DIR, "auto-", AUTO_KEEP);
  } catch (err) {
    console.error("Automatic backup failed", err);
  }
}

/* ---------- Restore ---------- */

const TABLES = [
  "nodes",
  "edges",
  "tags",
  "node_tags",
  "assets",
  "positions",
  "canvases",
];

export type RestoreResult = { notes: number; images: number; safety: string };

// Runs one restore step, reports its name, and turns a hang into a visible error.
async function step<T>(
  label: string,
  job: () => Promise<T>,
  onProgress?: (label: string) => void,
  timeoutMs = 20000
): Promise<T> {
  onProgress?.(label);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      job(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`no response after ${timeoutMs / 1000}s`)),
          timeoutMs
        );
      }),
    ]);
    return result;
  } catch (err) {
    console.error("Restore failed at: " + label, err);
    throw new Error(`Restore failed at "${label}": ${String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

export async function restoreFrom(
  zipPath: string,
  onProgress?: (label: string) => void
): Promise<RestoreResult> {
  const st = <T,>(label: string, job: () => Promise<T>, ms?: number) =>
    step(label, job, onProgress, ms);
  // 1. Read and validate the backup before touching anything.
  const files = await st("read backup zip", async () =>
    unzipSync(await fs.readFile(zipPath))
  );
  const dbBytes = files["2ndbrain.db"];
  if (!dbBytes) {
    throw new Error("This zip is not a 2ndBrain backup (2ndbrain.db is missing).");
  }
  const assetEntries = Object.entries(files).filter(([name]) => {
    if (!name.startsWith("assets/") || name.endsWith("/")) return false;
    if (name.includes("..") || name.includes("\\")) {
      throw new Error("Backup contains an unsafe file path: " + name);
    }
    return true;
  });

  // 2. Safety backup of the current state.
  const safetyDir = await ensureDir(SAFETY_DIR);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safety = await join(safetyDir, `before-restore-${stamp}.zip`);
  await st(
    "safety backup",
    async () => {
      await backupTo(safety);
      await trimOld(SAFETY_DIR, "before-restore-", SAFETY_KEEP);
    },
    120000
  );

  // 3. Open the backup database as a second, separate database.
  const root = await appDataDir();
  const tmpName = "restore-tmp.db";
  const tmpPath = await join(root, tmpName);
  await st("write temporary backup database", () =>
    fs.writeFile(tmpPath, dbBytes)
  );
  const bk = await st("open backup database", () =>
    Database.load(`sqlite:${tmpName}`)
  );
  const data: Record<string, Record<string, unknown>[]> = {};
  try {
    await st("read backup tables", async () => {
      for (const t of TABLES) {
        try {
          data[t] = await bk.select<Record<string, unknown>[]>(`SELECT * FROM ${t}`);
        } catch {
          data[t] = []; // older backups may lack a table
        }
      }
    });
  } finally {
    // Must name this database: close() without an argument closes ALL pools,
    // including the app's main database.
    await bk.close(`sqlite:${tmpName}`);
    for (const suffix of ["", "-wal", "-shm"]) {
      const f = tmpPath + suffix;
      if (await fs.exists(f)) await fs.remove(f);
    }
  }
  const backupNotes = data.nodes.filter((n) => n.type === "note").length;
  if (backupNotes === 0) {
    throw new Error(
      "The backup database was read but contains no notes, so nothing was changed."
    );
  }

  // 4. Images first (file names are hashes, so adding them is harmless).
  await st("copy images", async () => {
  for (const [name, bytes] of assetEntries) {
    const rel = name.slice("assets/".length);
    const slash = rel.lastIndexOf("/");
    if (slash > 0) {
      const dir = await join(root, "assets", rel.slice(0, slash));
      if (!(await fs.exists(dir))) await fs.mkdir(dir, { recursive: true });
    }
    await fs.writeFile(await join(root, "assets", rel), bytes);
  }
  });

  // 5. Replace the content of the live database.
  const db = await getDb();
  await st("replace database content", async () => {
  for (const t of [...TABLES].reverse()) await db.execute(`DELETE FROM ${t}`);
  for (const t of TABLES) {
    for (const row of data[t]) {
      const cols = Object.keys(row);
      if (!cols.length) continue;
      await db.execute(
        `INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols
          .map((_, i) => `$${i + 1}`)
          .join(", ")})`,
        cols.map((c) => row[c])
      );
    }
  }
  await db.execute(
    "INSERT OR IGNORE INTO canvases (id, name, created_at) VALUES ('home', 'Home', 0)"
  );
  await db.execute("DELETE FROM nodes_fts");
  await db.execute(
    `INSERT INTO nodes_fts (id, title, plain_text)
     SELECT id, title, plain_text FROM nodes WHERE type = 'note'`
  );
  });

  const after = await db.select<{ c: number }[]>(
    "SELECT COUNT(*) AS c FROM nodes WHERE type = 'note'"
  );
  if (after[0].c !== backupNotes) {
    throw new Error(
      `Restore check failed: the backup has ${backupNotes} notes but the app now has ${after[0].c}. Your previous state is in ${safety}`
    );
  }

  return {
    notes: data.nodes.filter((n) => n.type === "note" && n.deleted_at == null).length,
    images: assetEntries.length,
    safety,
  };
}
