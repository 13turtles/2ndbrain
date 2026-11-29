import { getDb } from "./db";
import { createEdge } from "./graph";

export function extractLinkTitles(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\[\[([^\[\]\n]+)\]\]/g)) {
    const t = m[1].trim();
    if (t) out.add(t);
  }
  return [...out];
}

export async function findNoteIdByTitle(title: string): Promise<string | null> {
  const db = await getDb();
  const rows = await db.select<{ id: string }[]>(
    `SELECT id FROM nodes
     WHERE type = 'note' AND deleted_at IS NULL AND title = $1 COLLATE NOCASE
     LIMIT 1`,
    [title]
  );
  return rows[0]?.id ?? null;
}

// Creates a link for every [[Title]] that matches an existing note.
// Returns the titles that don't match any note yet.
export async function syncTextLinks(
  noteId: string,
  text: string
): Promise<string[]> {
  const unresolved: string[] = [];
  for (const title of extractLinkTitles(text)) {
    const id = await findNoteIdByTitle(title);
    if (id) await createEdge(noteId, id);
    else unresolved.push(title);
  }
  return unresolved;
}
