import { getDb } from "./db";

export type LinkRow = { id: string; node_a: string; node_b: string };
export type LinkedNote = { edge_id: string; id: string; title: string };
export type CanvasInfo = { id: string; name: string };

export async function listCanvases(): Promise<CanvasInfo[]> {
  const db = await getDb();
  return db.select<CanvasInfo[]>(
    "SELECT id, name FROM canvases ORDER BY created_at, name COLLATE NOCASE"
  );
}

export async function createCanvas(name: string): Promise<string> {
  const db = await getDb();
  const id = crypto.randomUUID();
  await db.execute(
    "INSERT INTO canvases (id, name, created_at) VALUES ($1, $2, $3)",
    [id, name, Date.now()]
  );
  return id;
}

export async function renameCanvas(id: string, name: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE canvases SET name = $1 WHERE id = $2", [name, id]);
}

export async function deleteCanvas(id: string): Promise<void> {
  if (id === "home") return;
  const db = await getDb();
  await db.execute("DELETE FROM positions WHERE view_id = $1", [id]);
  await db.execute("DELETE FROM canvases WHERE id = $1", [id]);
}

export async function loadPositions(
  viewId: string
): Promise<Record<string, { x: number; y: number }>> {
  const db = await getDb();
  const rows = await db.select<{ node_id: string; x: number; y: number }[]>(
    "SELECT node_id, x, y FROM positions WHERE view_id = $1",
    [viewId]
  );
  const out: Record<string, { x: number; y: number }> = {};
  for (const r of rows) out[r.node_id] = { x: r.x, y: r.y };
  return out;
}

export async function savePosition(
  viewId: string,
  id: string,
  x: number,
  y: number
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO positions (node_id, view_id, x, y) VALUES ($1, $2, $3, $4)
     ON CONFLICT(node_id, view_id) DO UPDATE SET x = excluded.x, y = excluded.y`,
    [id, viewId, x, y]
  );
}

export async function canvasNoteIds(viewId: string): Promise<string[]> {
  const db = await getDb();
  const rows = await db.select<{ node_id: string }[]>(
    "SELECT node_id FROM positions WHERE view_id = $1",
    [viewId]
  );
  return rows.map((r) => r.node_id);
}

export async function addToCanvas(
  viewId: string,
  id: string,
  x: number,
  y: number
): Promise<void> {
  await savePosition(viewId, id, x, y);
}

export async function removeFromCanvas(
  viewId: string,
  id: string
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "DELETE FROM positions WHERE view_id = $1 AND node_id = $2",
    [viewId, id]
  );
}

export async function listEdges(): Promise<LinkRow[]> {
  const db = await getDb();
  return db.select<LinkRow[]>("SELECT id, node_a, node_b FROM edges");
}

export async function createEdge(a: string, b: string): Promise<void> {
  if (a === b) return;
  const [x, y] = a < b ? [a, b] : [b, a];
  const db = await getDb();
  await db.execute(
    `INSERT OR IGNORE INTO edges (id, node_a, node_b, kind, created_at)
     VALUES ($1, $2, $3, 'related', $4)`,
    [crypto.randomUUID(), x, y, Date.now()]
  );
}

export async function deleteEdge(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM edges WHERE id = $1", [id]);
}

export async function linkedNotes(noteId: string): Promise<LinkedNote[]> {
  const db = await getDb();
  return db.select<LinkedNote[]>(
    `SELECT e.id AS edge_id, n.id AS id, n.title AS title
     FROM edges e
     JOIN nodes n
       ON n.id = CASE WHEN e.node_a = $1 THEN e.node_b ELSE e.node_a END
     WHERE (e.node_a = $1 OR e.node_b = $1)
       AND n.type = 'note' AND n.deleted_at IS NULL
     ORDER BY n.title COLLATE NOCASE`,
    [noteId]
  );
}
