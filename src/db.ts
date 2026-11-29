import Database from "@tauri-apps/plugin-sql";

let dbPromise: Promise<Database> | null = null;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS nodes (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL DEFAULT 'note',
    title TEXT NOT NULL DEFAULT '',
    content TEXT,
    plain_text TEXT NOT NULL DEFAULT '',
    date_start TEXT,
    date_end TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS edges (
    id TEXT PRIMARY KEY,
    node_a TEXT NOT NULL,
    node_b TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'related',
    created_at INTEGER NOT NULL,
    CHECK (node_a < node_b),
    UNIQUE (node_a, node_b, kind)
  )`,
  `CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    color TEXT,
    parent_id TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS node_tags (
    node_id TEXT NOT NULL,
    tag_id TEXT NOT NULL,
    PRIMARY KEY (node_id, tag_id)
  )`,
  `CREATE TABLE IF NOT EXISTS assets (
    id TEXT PRIMARY KEY,
    node_id TEXT NOT NULL,
    path TEXT NOT NULL,
    thumb_path TEXT,
    mime TEXT,
    width INTEGER,
    height INTEGER,
    hash TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS positions (
    node_id TEXT NOT NULL,
    view_id TEXT NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    PRIMARY KEY (node_id, view_id)
  )`,
];

export function getDb(): Promise<Database> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await Database.load("sqlite:2ndbrain.db");
        for (const sql of SCHEMA) {
        await db.execute(sql);
      }
      await db.execute(
        `CREATE VIRTUAL TABLE IF NOT EXISTS nodes_fts USING fts5(
          id UNINDEXED, title, plain_text, tokenize='trigram'
        )`
      );
      await db.execute(
        `INSERT INTO nodes_fts (id, title, plain_text)
         SELECT id, title, plain_text FROM nodes
         WHERE type = 'note' AND id NOT IN (SELECT id FROM nodes_fts)`
      );
            await db.execute(
        `CREATE TABLE IF NOT EXISTS canvases (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )`
      );
      await db.execute(
        "INSERT OR IGNORE INTO canvases (id, name, created_at) VALUES ('home', 'Home', 0)"
      );
      return db;
    })();
  }
  return dbPromise;
}