import { getDb } from "./db";

export type Tag = { id: string; name: string; color: string | null };
export type TagCount = Tag & { count: number };

const COLORS = ["#FF4C00", "#5AA4AE", "#789262", "#9E8368", "#F0C239"];

export async function listTags(): Promise<TagCount[]> {
  const db = await getDb();
  return db.select<TagCount[]>(
    `SELECT t.id, t.name, t.color, COUNT(n.id) AS count
     FROM tags t
     JOIN node_tags nt ON nt.tag_id = t.id
     JOIN nodes n ON n.id = nt.node_id AND n.deleted_at IS NULL
     GROUP BY t.id
     ORDER BY t.name COLLATE NOCASE`
  );
}

export async function allTagNames(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.select<{ name: string }[]>(
    "SELECT name FROM tags ORDER BY name COLLATE NOCASE"
  );
  return rows.map((r) => r.name);
}

export async function tagsForNote(noteId: string): Promise<Tag[]> {
  const db = await getDb();
  return db.select<Tag[]>(
    `SELECT t.id, t.name, t.color FROM tags t
     JOIN node_tags nt ON nt.tag_id = t.id
     WHERE nt.node_id = $1
     ORDER BY t.name COLLATE NOCASE`,
    [noteId]
  );
}

export async function addTagToNote(
  noteId: string,
  rawName: string
): Promise<void> {
  const name = rawName.trim().replace(/^#/, "");
  if (!name) return;
  const db = await getDb();
  const found = await db.select<{ id: string }[]>(
    "SELECT id FROM tags WHERE name = $1 COLLATE NOCASE",
    [name]
  );
  let tagId = found[0]?.id;
  if (!tagId) {
    const n = await db.select<{ c: number }[]>(
      "SELECT COUNT(*) AS c FROM tags"
    );
    tagId = crypto.randomUUID();
    await db.execute(
      "INSERT INTO tags (id, name, color) VALUES ($1, $2, $3)",
      [tagId, name, COLORS[(n[0]?.c ?? 0) % COLORS.length]]
    );
  }
  await db.execute(
    "INSERT OR IGNORE INTO node_tags (node_id, tag_id) VALUES ($1, $2)",
    [noteId, tagId]
  );
}

export async function removeTagFromNote(
  noteId: string,
  tagId: string
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "DELETE FROM node_tags WHERE node_id = $1 AND tag_id = $2",
    [noteId, tagId]
  );
}

export async function noteIdsWithTag(tagId: string): Promise<string[]> {
  const db = await getDb();
  const rows = await db.select<{ node_id: string }[]>(
    "SELECT node_id FROM node_tags WHERE tag_id = $1",
    [tagId]
  );
  return rows.map((r) => r.node_id);
}

// Tags of every visible note in one query (used for chips on canvas cards).
export async function tagsByNote(): Promise<Record<string, Tag[]>> {
  const db = await getDb();
  const rows = await db.select<(Tag & { node_id: string })[]>(
    `SELECT nt.node_id, t.id, t.name, t.color
     FROM node_tags nt
     JOIN tags t ON t.id = nt.tag_id
     JOIN nodes n ON n.id = nt.node_id AND n.deleted_at IS NULL
     ORDER BY t.name COLLATE NOCASE`
  );
  const out: Record<string, Tag[]> = {};
  for (const r of rows) {
    (out[r.node_id] ??= []).push({ id: r.id, name: r.name, color: r.color });
  }
  return out;
}
