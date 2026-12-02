// Types for the small part of Node's built-in `node:sqlite` that test/memoryDb.ts uses.
// The project has no Node type definitions on purpose (the app runs in a web view,
// not in Node), so only this one test-only module is described here.
declare module "node:sqlite" {
  type Value = string | number | bigint | null | Uint8Array;

  export class StatementSync {
    all(...params: Value[]): unknown[];
    get(...params: Value[]): unknown;
    run(...params: Value[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  }

  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
  }
}
