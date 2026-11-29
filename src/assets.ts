import { appDataDir, join } from "@tauri-apps/api/path";
import { convertFileSrc } from "@tauri-apps/api/core";
import { exists, mkdir, remove, writeFile } from "@tauri-apps/plugin-fs";
import { getDb } from "./db";

const MAX_THUMB = 320;
const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

async function assetsRoot(): Promise<string> {
  return join(await appDataDir(), "assets");
}

async function sha256(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(d)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function saveImage(
  noteId: string,
  file: File
): Promise<{ id: string; src: string }> {
  const ext = EXT[file.type];
  if (!ext) throw new Error(`Unsupported image type: ${file.type || "unknown"}`);

  const buf = await file.arrayBuffer();
  const hash = await sha256(buf);
  const root = await assetsRoot();
  await mkdir(await join(root, "originals"), { recursive: true });
  await mkdir(await join(root, "thumbs"), { recursive: true });

  const bmp = await createImageBitmap(file);
  const w = bmp.width;
  const h = bmp.height;
  const scale = Math.min(1, MAX_THUMB / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const thumbBlob = await new Promise<Blob | null>((res) =>
    canvas.toBlob(res, "image/webp", 0.8)
  );
  if (!thumbBlob) throw new Error("Could not create thumbnail");
  const thumbExt = thumbBlob.type === "image/webp" ? "webp" : "png";

  const relOrig = `originals/${hash}.${ext}`;
  const relThumb = `thumbs/${hash}.${thumbExt}`;
  const origPath = await join(root, relOrig);
  const thumbPath = await join(root, relThumb);

  if (!(await exists(origPath))) {
    await writeFile(origPath, new Uint8Array(buf));
  }
  if (!(await exists(thumbPath))) {
    await writeFile(thumbPath, new Uint8Array(await thumbBlob.arrayBuffer()));
  }

  const db = await getDb();
  const id = crypto.randomUUID();
  await db.execute(
    `INSERT INTO assets (id, node_id, path, thumb_path, mime, width, height, hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, noteId, relOrig, relThumb, file.type, w, h, hash]
  );
  return { id, src: convertFileSrc(origPath) };
}

type PMNode = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
};

// Rebuilds image addresses from asset IDs, so the notes survive moving the app folder.
export async function resolveImages(contentJson: string): Promise<string> {
  let doc: PMNode;
  try {
    doc = JSON.parse(contentJson) as PMNode;
  } catch {
    return contentJson;
  }
  const ids = new Set<string>();
  const collect = (n: PMNode) => {
    if (n.type === "image" && typeof n.attrs?.assetId === "string") {
      ids.add(n.attrs.assetId);
    }
    n.content?.forEach(collect);
  };
  collect(doc);
  if (ids.size === 0) return contentJson;

  const db = await getDb();
  const rows = await db.select<{ id: string; path: string }[]>(
    "SELECT id, path FROM assets"
  );
  const paths = new Map(rows.map((r) => [r.id, r.path]));
  const root = await assetsRoot();
  const srcs = new Map<string, string>();
  for (const id of ids) {
    const p = paths.get(id);
    if (p) srcs.set(id, convertFileSrc(await join(root, p)));
  }
  const apply = (n: PMNode) => {
    if (n.type === "image" && typeof n.attrs?.assetId === "string") {
      const s = srcs.get(n.attrs.assetId);
      if (s) n.attrs.src = s;
    }
    n.content?.forEach(apply);
  };
  apply(doc);
  return JSON.stringify(doc);
}

export async function firstThumbs(): Promise<Record<string, string>> {
  const db = await getDb();
  const rows = await db.select<{ node_id: string; thumb_path: string }[]>(
    `SELECT node_id, thumb_path FROM assets
     WHERE rowid IN (
       SELECT MIN(rowid) FROM assets WHERE thumb_path IS NOT NULL GROUP BY node_id
     )`
  );
  const root = await assetsRoot();
  const out: Record<string, string> = {};
  for (const r of rows) {
    out[r.node_id] = convertFileSrc(await join(root, r.thumb_path));
  }
  return out;
}

// Called when a note is deleted forever. Files are removed only if no other note uses them.
export async function removeAssetsForNote(noteId: string): Promise<void> {
  const db = await getDb();
  const rows = await db.select<
    { path: string; thumb_path: string | null; hash: string }[]
  >("SELECT path, thumb_path, hash FROM assets WHERE node_id = $1", [noteId]);
  await db.execute("DELETE FROM assets WHERE node_id = $1", [noteId]);
  const root = await assetsRoot();
  for (const r of rows) {
    const left = await db.select<{ c: number }[]>(
      "SELECT COUNT(*) AS c FROM assets WHERE hash = $1",
      [r.hash]
    );
    if ((left[0]?.c ?? 0) > 0) continue;
    for (const rel of [r.path, r.thumb_path]) {
      if (!rel) continue;
      const p = await join(root, rel);
      try {
        if (await exists(p)) await remove(p);
      } catch {
        /* ignore */
      }
    }
  }
}
