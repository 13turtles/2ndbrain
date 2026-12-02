// A pretend file system, used only by tests. It stands in for both
// `@tauri-apps/plugin-fs` and `@tauri-apps/api/path`, so code that reads and
// writes files can be tested without touching a single real file.
//
// Use it in a test file like this:
//   vi.mock("@tauri-apps/plugin-fs", () => import("./test/fakeFs"));
//   vi.mock("@tauri-apps/api/path", () => import("./test/fakeFs"));
//   import { files, resetFs } from "./test/fakeFs";
//   beforeEach(resetFs);

/** Pretend files: full path → content. */
export const files = new Map<string, Uint8Array>();
/** Pretend folders (full paths). */
export const dirs = new Set<string>();

let dataDir = "/data";

export function resetFs(): void {
  files.clear();
  dirs.clear();
  dataDir = "/data";
}

/** Changes what appDataDir() returns (for paths with unusual characters). */
export function setAppDataDir(path: string): void {
  dataDir = path;
}

export const bytes = (text: string) => new TextEncoder().encode(text);
export const textOf = (path: string) => {
  const content = files.get(path);
  if (!content) throw new Error(`No pretend file at ${path}`);
  return new TextDecoder().decode(content);
};

/* ---- @tauri-apps/api/path ---- */

export async function appDataDir(): Promise<string> {
  return dataDir;
}

export async function join(...parts: string[]): Promise<string> {
  return parts.join("/").replace(/\/+/g, "/");
}

/* ---- @tauri-apps/plugin-fs ---- */

const missing = (path: string) => new Error(`No such file or directory: ${path}`);

export async function exists(path: string): Promise<boolean> {
  return files.has(path) || dirs.has(path);
}

export async function mkdir(path: string, _options?: { recursive?: boolean }): Promise<void> {
  // Adds the folder and all folders above it.
  let p = path;
  while (p && p !== "/") {
    dirs.add(p);
    p = p.slice(0, p.lastIndexOf("/"));
  }
}

export async function readDir(dir: string) {
  const names = new Set<string>();
  for (const p of [...files.keys(), ...dirs]) {
    if (p.startsWith(dir + "/")) names.add(p.slice(dir.length + 1).split("/")[0]);
  }
  return [...names].map((name) => ({
    name,
    isFile: files.has(`${dir}/${name}`),
    isDirectory: dirs.has(`${dir}/${name}`),
    isSymlink: false,
  }));
}

export async function remove(path: string): Promise<void> {
  if (!files.delete(path) && !dirs.delete(path)) throw missing(path);
}

export async function readFile(path: string): Promise<Uint8Array> {
  const content = files.get(path);
  if (!content) throw missing(path);
  return content;
}

export async function writeFile(path: string, data: Uint8Array): Promise<void> {
  files.set(path, data);
}

export async function writeTextFile(path: string, data: string): Promise<void> {
  files.set(path, bytes(data));
}
