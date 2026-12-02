# AGENTS.md

Guidance for AI coding agents (Claude Code, Codex, Copilot, Cursor and others) working on this repository. People are welcome to read it too; the human-facing docs are in [README.md](README.md).

## What this project is

2ndBrain is a small, **local-first notes app for the Mac**: linked notes (`[[Title]]`), free-form canvases, a calendar, fast search (including Chinese), tags, backups. No account, no cloud, no network.

| Part | Technology |
|---|---|
| Shell | Tauri 2 (Rust, in `src-tauri/`) |
| UI | React 19, TypeScript, Tailwind CSS 4 |
| Editor | TipTap 3, with custom `[[link]]` and link-card extensions |
| Canvas | React Flow (`@xyflow/react`) |
| Storage | SQLite via `@tauri-apps/plugin-sql`, full-text search with FTS5 (`trigram`) |

Almost all app logic is TypeScript in `src/`. The Rust side is a thin shell (plugins, config, icons) and rarely needs changes.

## Commands

| What | Command |
|---|---|
| Install packages | `npm install` |
| Run the app (hot reload) | `npm run app` (runs `tauri dev`; quit with ⌘Q) |
| Type check | `npx tsc --noEmit` |
| Unit tests | `npm test` (Vitest; `npm run test:watch` while working) |
| Test coverage | `npm run coverage` (report in `coverage/index.html`) |
| Build the `.app` | `npm run tauri build -- --bundles app` |

**Before you say a change is done**, run `npx tsc --noEmit` and `npm test`; both must pass. The same two checks run on every pull request (`.github/workflows/checks.yml`). They cannot open the app window, so for UI changes, say what the person should click to test it in `npm run app`.

## Project layout

```
src/
  App.tsx           sidebar, notes view, settings, theme, autosave
  Editor.tsx        TipTap editor, [[ autocomplete, format bar, image drops
  Canvas.tsx        React Flow canvases
  Calendar.tsx      month view and daily notes
  QuickSwitcher.tsx ⌘K switcher
  Data.tsx          backup, restore and export page
  db.ts             schema, created on start (CREATE TABLE IF NOT EXISTS)
  notes.ts, tags.ts, graph.ts, links.ts, assets.ts, dates.ts   data layer and helpers
  backups.ts        automatic, safety and restore logic
  exporter.ts       Markdown, JSON and backup zip
  tokens.css        design tokens (light and dark)
  *.test.ts         unit tests next to the module they test
src-tauri/          Rust shell, tauri.conf.json, capabilities, icons
```

## Rules

1. **Local-first.** No network calls, no accounts, no analytics or telemetry, no new dependency that phones home. Link cards stay offline (no fetching titles or favicons).
2. **Never lose data.** Anything that changes or deletes notes, files or the database needs a way back. Follow the existing patterns: soft delete to Trash (`deleted_at`), a safety backup before a restore, a count check after it. Schema changes in `db.ts` must keep existing databases working (add columns or tables; never drop or rename).
3. **Never change the app identifier** `com.yourname.secondbrain` in `src-tauri/tauri.conf.json`. It names the data folder (`~/Library/Application Support/com.yourname.secondbrain/`); changing it would leave every existing note behind.
4. **Use the design tokens**, not raw colours: Tailwind classes such as `bg-surface`, `bg-side`, `text-text`, `text-muted`, `border-border`, `text-accent-text`, `bg-accent-strong` (defined in `src/tokens.css`, mapped in `src/index.css`). Every screen must work in light **and** dark mode.
5. **Keep the Tauri versions in step.** The npm packages `@tauri-apps/*` and the Rust crates `tauri`, `tauri-build`, `tauri-plugin-*` must share the same major.minor version, or the build fails. Do not bump one side alone. Dependabot is set to allow only patch updates for them.
6. **Small and readable over clever.** The maintainer is learning, so prefer plain code with a short comment on the *why*. Keep each change focused on one thing.
7. **No real user data in tests or experiments.** Tests need no app window; data modules run against the in-memory database in `src/test/memoryDb.ts`, and file code against the pretend file system in `src/test/fakeFs.ts` (see `notes.test.ts` and `backups.test.ts` for the pattern). For measurements, use a scratch database with invented notes, never the real data folder.

## Gotchas

- `db.close()` from plugin-sql **without an argument closes all connections**, including the app's main database. Always pass the name, for example `db.close("sqlite:restore-tmp.db")`.
- macOS file names are case-insensitive: a component `Graph.tsx` clashes with the module `graph.ts`. Keep component and module names distinct.
- Tailwind 4 writes the important marker as a suffix (`border-accent-text!`), not a prefix.
- The dev app (`npm run app`) and the built app share the **same** data folder. Quit one before opening the other.
- Search: queries of 3 or more characters use FTS5; 1–2 characters fall back to `LIKE` (needed for short Chinese words). Keep both paths working.
- Check `event.isComposing` (or `e.nativeEvent.isComposing`) before acting on Enter or Escape in inputs, so Chinese and other IME input is not cut off.
- Edges (links between notes) are undirected and stored with `node_a < node_b`. Create them through `createEdge()` in `graph.ts`, which sorts the pair for you.

## Working with the maintainer

- **Explain before editing.** Before a non-trivial change, say in plain words which files change and why, and wait for a go-ahead. Work in small steps the maintainer can test one by one.
- When giving code to paste by hand (not editing files directly), give the **whole file** or a clearly marked complete block, never a fragment with "..." in it.
- Do not commit, push, rewrite git history or delete files unless asked. The maintainer commits with GitHub Desktop.
- Ask when unsure. A short question is better than a wrong guess.
