// A stand-in for the Tauri SQL plugin, used only by tests.
//
// It runs the app's real SQL against a temporary SQLite database that lives in
// memory (Node's built-in `node:sqlite`), so tests check the real queries
// without a Tauri window and without ever touching the user's notes.
//
// Use it in a test file like this:
//   vi.mock("@tauri-apps/plugin-sql", () => import("./test/memoryDb"));
//   import { resetDb, rows } from "./test/memoryDb";
//   beforeEach(resetDb);
import { DatabaseSync } from "node:sqlite";

type Param = string | number | null;

const MAIN = "sqlite:2ndbrain.db";

let main: DatabaseSync | null = null;
let mainClosed = false;
// Other databases a test provides, by name (restore opens "sqlite:restore-tmp.db").
const provided = new Map<string, DatabaseSync>();
// Every close() call, so tests can check which database was closed.
export const closeCalls: (string | undefined)[] = [];
// What VACUUM INTO (the backup's database copy) should do; a test sets it.
let vacuumInto: ((path: string) => void) | null = null;

function mainDb(): DatabaseSync {
  if (!main) main = new DatabaseSync(":memory:");
  return main;
}

// The app writes parameters as $1, $2 … (the plugin's style). Plain SQLite
// reads $1 as a *name*, so it is turned into ?1 (a numbered position).
const numbered = (sql: string) => sql.replace(/\$(\d+)/g, "?$1");

// Rows from node:sqlite have no prototype; copy them into plain objects.
const plain = <T>(list: unknown[]): T => list.map((r) => ({ ...(r as object) })) as T;

export default class MemoryDatabase {
  private constructor(private readonly name: string) {}

  static async load(name: string): Promise<MemoryDatabase> {
    if (name !== MAIN && !provided.has(name)) {
      throw new Error(`Test database ${name} was not provided (use provideDatabase)`);
    }
    return new MemoryDatabase(name);
  }

  private db(): DatabaseSync {
    if (this.name === MAIN) {
      // The real plugin's close() without a name closes ALL databases, the
      // main one included. Imitate that, so such a mistake fails the tests.
      if (mainClosed) throw new Error("The main database was closed");
      return mainDb();
    }
    return provided.get(this.name)!;
  }

  async select<T>(sql: string, params: Param[] = []): Promise<T> {
    return plain<T>(this.db().prepare(numbered(sql)).all(...params));
  }

  async execute(sql: string, params: Param[] = []) {
    const vacuum = /^\s*VACUUM INTO '((?:[^']|'')*)'\s*$/i.exec(sql);
    if (vacuum) {
      if (!vacuumInto) throw new Error("VACUUM INTO used, but the test set no onVacuumInto");
      vacuumInto(vacuum[1].replace(/''/g, "'"));
      return { rowsAffected: 0, lastInsertId: 0 };
    }
    const r = this.db().prepare(numbered(sql)).run(...params);
    return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) };
  }

  async close(name?: string): Promise<boolean> {
    closeCalls.push(name);
    if (name === undefined) mainClosed = true;
    return true;
  }
}

// Empties every table between tests (the tables themselves stay, as created
// by db.ts), puts back the built-in Home canvas and forgets test settings.
export function resetDb(): void {
  mainClosed = false;
  closeCalls.length = 0;
  provided.clear();
  vacuumInto = null;
  const names = mainDb()
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' AND name NOT LIKE 'nodes_fts_%'")
    .all() as { name: string }[];
  for (const { name } of names) mainDb().exec(`DELETE FROM "${name}"`);
  const hasFts = mainDb().prepare("SELECT 1 FROM sqlite_master WHERE name = 'nodes_fts'").get();
  if (hasFts) mainDb().exec("DELETE FROM nodes_fts");
  if (names.some((n) => n.name === "canvases")) {
    mainDb().exec("INSERT INTO canvases (id, name, created_at) VALUES ('home', 'Home', 0)");
  }
}

// Reads rows of the main database directly, to check what a function really stored.
export function rows<T = Record<string, unknown>>(sql: string, ...params: Param[]): T[] {
  return plain<T[]>(mainDb().prepare(numbered(sql)).all(...params));
}

// Makes a second database available under `name`, filled by the given SQL.
export function provideDatabase(name: string, sql: string): void {
  const db = new DatabaseSync(":memory:");
  db.exec(sql);
  provided.set(name, db);
}

// Decides what the backup's "VACUUM INTO '<path>'" does (receives the path).
export function onVacuumInto(handler: (path: string) => void): void {
  vacuumInto = handler;
}
