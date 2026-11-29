import { appDataDir, join } from "@tauri-apps/api/path";
import {
  exists,
  mkdir,
  readFile,
  remove,
  writeFile,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { strToU8, zipSync } from "fflate";
import { getDb } from "./db";
import { todayIso } from "./dates";
import { hostOf } from "./LinkCard";

/* ---------- JSON ---------- */

export async function exportJsonTo(path: string): Promise<void> {
  const db = await getDb();
  const out: Record<string, unknown> = {
    app: "2ndBrain",
    version: 1,
    exported_at: new Date().toISOString(),
  };
  for (const t of [
    "nodes",
    "edges",
    "tags",
    "node_tags",
    "assets",
    "positions",
    "canvases",
  ]) {
    out[t] = await db.select(`SELECT * FROM ${t}`);
  }
  await writeTextFile(path, JSON.stringify(out, null, 2));
}

/* ---------- Markdown ---------- */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PM = { type?: string; text?: string; attrs?: Record<string, any>; marks?: { type: string; attrs?: Record<string, any> }[]; content?: PM[] };

function wrapMarks(text: string, marks: PM["marks"] = []): string {
  let s = text;
  for (const m of marks) {
    if (m.type === "code") s = "`" + s + "`";
    else if (m.type === "bold") s = `**${s}**`;
    else if (m.type === "italic") s = `*${s}*`;
    else if (m.type === "strike") s = `~~${s}~~`;
  }
  // Links wrap everything else: [**bold text**](https://…)
  const link = marks.find((m) => m.type === "link");
  const href = link?.attrs?.href;
  if (typeof href === "string" && href) s = `[${s}](${href})`;
  return s;
}

export function toMarkdown(doc: PM, imgFile: (assetId: unknown) => string | null): string {
  const imageMd = (n: PM) => {
    const f = imgFile(n.attrs?.assetId);
    return f ? `![](${f})` : "";
  };

  const inline = (content: PM[] = []): string =>
    content
      .map((n) => {
        if (n.type === "text") return wrapMarks(n.text ?? "", n.marks);
        if (n.type === "hardBreak") return "  \n";
        if (n.type === "image") return imageMd(n);
        return "";
      })
      .join("");

  const listItem = (li: PM, indent: string, bullet: string): string => {
    const parts = li.content ?? [];
    const first = parts[0] ? block(parts[0], "").replace(/^\s+/, "") : "";
    const rest = parts.slice(1).map((p) => block(p, indent + "  "));
    return [indent + bullet + first, ...rest].join("\n");
  };

  const block = (n: PM, indent: string): string => {
    switch (n.type) {
      case "paragraph":
        return indent + inline(n.content);
      case "heading": {
        const level = Math.min(6, Math.max(1, Number(n.attrs?.level ?? 1)));
        return "#".repeat(level) + " " + inline(n.content);
      }
      case "bulletList":
        return (n.content ?? []).map((li) => listItem(li, indent, "- ")).join("\n");
      case "orderedList": {
        const start = Number(n.attrs?.start ?? 1);
        return (n.content ?? [])
          .map((li, i) => listItem(li, indent, `${start + i}. `))
          .join("\n");
      }
      case "blockquote":
        return (n.content ?? [])
          .map((c) => block(c, ""))
          .join("\n\n")
          .split("\n")
          .map((l) => "> " + l)
          .join("\n");
      case "codeBlock":
        return (
          "```" +
          (n.attrs?.language ?? "") +
          "\n" +
          (n.content ?? []).map((c) => c.text ?? "").join("") +
          "\n```"
        );
      case "horizontalRule":
        return "---";
      case "image":
        return imageMd(n);
      case "linkCard": {
        const url = String(n.attrs?.url ?? "");
        return `[${n.attrs?.title || hostOf(url)}](${url})`;
      }
      default:
        return inline(n.content);
    }
  };

  return (doc.content ?? []).map((n) => block(n, "")).join("\n\n");
}

const safeStem = (t: string) =>
  t.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/\s+/g, " ").trim().slice(0, 80) ||
  "Untitled";

export async function exportMarkdownTo(
  dir: string
): Promise<{ notes: number; images: number; folder: string }> {
  const db = await getDb();
  const root = await appDataDir();

  const notes = await db.select<
    {
      id: string;
      title: string;
      content: string | null;
      date_start: string | null;
      created_at: number;
      updated_at: number;
    }[]
  >(
    `SELECT id, title, content, date_start, created_at, updated_at FROM nodes
     WHERE type = 'note' AND deleted_at IS NULL ORDER BY created_at`
  );

  const tagRows = await db.select<{ node_id: string; name: string }[]>(
    `SELECT nt.node_id, t.name FROM node_tags nt JOIN tags t ON t.id = nt.tag_id`
  );
  const tagMap = new Map<string, string[]>();
  for (const r of tagRows) {
    tagMap.set(r.node_id, [...(tagMap.get(r.node_id) ?? []), r.name]);
  }

  const edgeRows = await db.select<{ node_a: string; node_b: string }[]>(
    "SELECT node_a, node_b FROM edges"
  );
  const adj = new Map<string, string[]>();
  for (const e of edgeRows) {
    adj.set(e.node_a, [...(adj.get(e.node_a) ?? []), e.node_b]);
    adj.set(e.node_b, [...(adj.get(e.node_b) ?? []), e.node_a]);
  }

  const assetRows = await db.select<{ id: string; path: string }[]>(
    "SELECT id, path FROM assets"
  );
  const assetPaths = new Map(assetRows.map((a) => [a.id, a.path]));

  const used = new Set<string>();
  const stems = new Map<string, string>();
  for (const n of notes) {
    const base = safeStem(n.title);
    let s = base;
    let i = 2;
    while (used.has(s.toLowerCase())) s = `${base} (${i++})`;
    used.add(s.toLowerCase());
    stems.set(n.id, s);
  }

  const folder = await join(dir, `2ndBrain export ${todayIso()}`);
  await mkdir(folder, { recursive: true });

  const imgPaths = new Map<string, string>();
  const imgFile = (assetId: unknown): string | null => {
    const rel = typeof assetId === "string" ? assetPaths.get(assetId) : undefined;
    if (!rel) return null;
    const name = rel.split("/").pop() ?? rel;
    imgPaths.set(name, rel);
    return `images/${name}`;
  };

  for (const n of notes) {
    const fm = ["---", `title: ${JSON.stringify(n.title || "Untitled")}`];
    if (n.date_start) fm.push(`date: ${n.date_start}`);
    const tags = tagMap.get(n.id) ?? [];
    if (tags.length) fm.push(`tags: [${tags.map((t) => JSON.stringify(t)).join(", ")}]`);
    fm.push(
      `created: ${new Date(n.created_at).toISOString()}`,
      `updated: ${new Date(n.updated_at).toISOString()}`,
      "---"
    );

    let body = "";
    if (n.content) {
      try {
        body = toMarkdown(JSON.parse(n.content) as PM, imgFile);
      } catch {
        body = "";
      }
    }

    let md = fm.join("\n") + "\n\n" + (n.title ? `# ${n.title}\n\n` : "") + body;
    const links = (adj.get(n.id) ?? [])
      .map((id) => stems.get(id))
      .filter((s): s is string => !!s);
    if (links.length) {
      md += "\n\n## Connections\n\n" + links.map((s) => `- [[${s}]]`).join("\n");
    }
    md += "\n";

    await writeTextFile(await join(folder, `${stems.get(n.id)}.md`), md);
  }

  if (imgPaths.size > 0) {
    const imgDir = await join(folder, "images");
    await mkdir(imgDir, { recursive: true });
    for (const [name, rel] of imgPaths) {
      try {
        const bytes = await readFile(await join(root, "assets", rel));
        await writeFile(await join(imgDir, name), bytes);
      } catch (err) {
        console.error("Image skipped:", rel, err);
      }
    }
  }

  return { notes: notes.length, images: imgPaths.size, folder };
}

/* ---------- Backup zip ---------- */

const README = `2ndBrain backup

To restore:
1. Quit 2ndBrain.
2. Unzip this file.
3. Copy 2ndbrain.db and the assets folder into the app data folder
   (~/Library/Application Support/<app identifier>/), replacing what is there.
4. Start 2ndBrain.
`;

export async function backupTo(path: string): Promise<void> {
  const db = await getDb();
  const root = await appDataDir();
  const tmp = await join(root, "backup-tmp.db");
  if (await exists(tmp)) await remove(tmp);
  await db.execute(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  const dbBytes = await readFile(tmp);
  await remove(tmp);

  const files: Record<string, Uint8Array> = {
    "2ndbrain.db": dbBytes,
    "README.txt": strToU8(README),
  };
  const rows = await db.select<{ path: string; thumb_path: string | null }[]>(
    "SELECT DISTINCT path, thumb_path FROM assets"
  );
  for (const r of rows) {
    for (const rel of [r.path, r.thumb_path]) {
      if (!rel) continue;
      const p = await join(root, "assets", rel);
      if (await exists(p)) files[`assets/${rel}`] = await readFile(p);
    }
  }
  await writeFile(path, zipSync(files));
}
