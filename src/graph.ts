import { getDb } from "./db";

export type LinkRow = { id: string; node_a: string; node_b: string };

const VIEW = "home";

export async function loadPositions(): Promise<
  Record<string, { x: number; y: number }>
> {
  const db = await getDb();
  const rows = await db.select<{ node_id: string; x: number; y: number }[]>(
    "SELECT node_id, x, y FROM positions WHERE view_id = $1",
    [VIEW]
  );
  const out: Record<string, { x: number; y: number }> = {};
  for (const r of rows) out[r.node_id] = { x: r.x, y: r.y };
  return out;
}

export async function savePosition(
  id: string,
  x: number,
  y: number
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO positions (node_id, view_id, x, y) VALUES ($1, $2, $3, $4)
     ON CONFLICT(node_id, view_id) DO UPDATE SET x = excluded.x, y = excluded.y`,
    [id, VIEW, x, y]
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
