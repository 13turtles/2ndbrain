import { getDb } from "./db";
import { removeAssetsForNote } from "./assets";

export type Note = {
  id: string;
  title: string;
  content: string | null;
  plain_text: string;
  date_start: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
};

const COLUMNS =
  "id, title, content, plain_text, date_start, created_at, updated_at, deleted_at";

export async function listNotes(): Promise<Note[]> {
  const db = await getDb();
  return db.select<Note[]>(
    `SELECT ${COLUMNS} FROM nodes
     WHERE type = 'note' AND deleted_at IS NULL
     ORDER BY updated_at DESC`
  );
}

export async function listDated(): Promise<Note[]> {
  const db = await getDb();
  return db.select<Note[]>(
    `SELECT ${COLUMNS} FROM nodes
     WHERE type = 'note' AND deleted_at IS NULL AND date_start IS NOT NULL
     ORDER BY date_start, updated_at`
  );
}

export async function listTrash(): Promise<Note[]> {
  const db = await getDb();
  return db.select<Note[]>(
    `SELECT ${COLUMNS} FROM nodes
     WHERE type = 'note' AND deleted_at IS NOT NULL
     ORDER BY deleted_at DESC`
  );
}

export async function createNote(
  title = "Untitled",
  date: string | null = null
): Promise<Note> {
  const db = await getDb();
  const now = Date.now();
  const note: Note = {
    id: crypto.randomUUID(),
    title,
    content: null,
    plain_text: "",
    date_start: date,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  await db.execute(
    `INSERT INTO nodes (id, type, title, content, plain_text, date_start, created_at, updated_at)
     VALUES ($1, 'note', $2, $3, $4, $5, $6, $7)`,
    [note.id, note.title, note.content, note.plain_text, date, now, now]
  );
  await db.execute(
    "INSERT INTO nodes_fts (id, title, plain_text) VALUES ($1, $2, $3)",
    [note.id, note.title, note.plain_text]
  );
  return note;
}

export async function updateNote(
  id: string,
  patch: { title: string; content: string; plain_text: string }
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `UPDATE nodes SET title = $1, content = $2, plain_text = $3, updated_at = $4
     WHERE id = $5`,
    [patch.title, patch.content, patch.plain_text, Date.now(), id]
  );
  await db.execute("DELETE FROM nodes_fts WHERE id = $1", [id]);
  await db.execute(
    "INSERT INTO nodes_fts (id, title, plain_text) VALUES ($1, $2, $3)",
    [id, patch.title, patch.plain_text]
  );
}

export async function setNoteDate(
  id: string,
  date: string | null
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE nodes SET date_start = $1, updated_at = $2 WHERE id = $3",
    [date, Date.now(), id]
  );
}

export async function softDeleteNote(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE nodes SET deleted_at = $1 WHERE id = $2", [
    Date.now(),
    id,
  ]);
}

export async function restoreNote(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE nodes SET deleted_at = NULL WHERE id = $1", [id]);
}

export async function purgeNote(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM edges WHERE node_a = $1 OR node_b = $1", [id]);
  await db.execute("DELETE FROM node_tags WHERE node_id = $1", [id]);
  await db.execute("DELETE FROM positions WHERE node_id = $1", [id]);
  await db.execute("DELETE FROM nodes_fts WHERE id = $1", [id]);
  await removeAssetsForNote(id);
  await db.execute("DELETE FROM nodes WHERE id = $1", [id]);
}

export async function purgeExpired(days = 30): Promise<void> {
  const db = await getDb();
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const rows = await db.select<{ id: string }[]>(
    "SELECT id FROM nodes WHERE deleted_at IS NOT NULL AND deleted_at < $1",
    [cutoff]
  );
  for (const r of rows) await purgeNote(r.id);
}

export async function searchNotes(q: string): Promise<Note[]> {
  const db = await getDb();
  if ([...q].length < 3) {
    const like = `%${q.replace(/[%_]/g, "")}%`;
    return db.select<Note[]>(
      `SELECT ${COLUMNS} FROM nodes
       WHERE type = 'note' AND deleted_at IS NULL
         AND (title LIKE $1 OR plain_text LIKE $1)
       ORDER BY updated_at DESC LIMIT 50`,
      [like]
    );
  }
  const phrase = `"${q.replace(/"/g, '""')}"`;
  return db.select<Note[]>(
    `SELECT n.id, n.title, n.content, n.plain_text, n.date_start,
            n.created_at, n.updated_at, n.deleted_at
     FROM nodes_fts JOIN nodes n ON n.id = nodes_fts.id
     WHERE nodes_fts MATCH $1 AND n.type = 'note' AND n.deleted_at IS NULL
     ORDER BY n.updated_at DESC LIMIT 50`,
    [phrase]
  );
}

export async function findDaily(
  date: string,
  title: string
): Promise<Note | null> {
  const db = await getDb();
  const rows = await db.select<Note[]>(
    `SELECT ${COLUMNS} FROM nodes
     WHERE type = 'note' AND deleted_at IS NULL
       AND date_start = $1 AND title = $2
     LIMIT 1`,
    [date, title]
  );
  return rows[0] ?? null;
}
