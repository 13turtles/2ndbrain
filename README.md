<p align="center">
  <img src="app-icon.png" alt="2ndBrain app icon" width="128" height="128">
</p>

<h1 align="center">2ndBrain</h1>

<p align="center">
  <a href="https://github.com/13turtles/2ndbrain/actions/workflows/checks.yml"><img src="https://github.com/13turtles/2ndbrain/actions/workflows/checks.yml/badge.svg?branch=main" alt="Checks: type check and tests"></a>
  <a href="#build-and-run-from-source"><img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/13turtles/2ndbrain/badges/coverage.json" alt="Test coverage"></a>
</p>

A light, local-first notes app for the Mac. Notes live as a **network of linked items**, not a fixed folder tree: link them with `[[double brackets]]`, arrange them on free-form canvases, find them again with fast search, and keep everything on your own machine.

No account, no cloud, no tracking. Your notes never leave your computer.

> **Status:** early, but usable day to day. Built and tested on an Intel Mac running macOS 15. Building from source on Apple silicon should work with the same steps, but has not been tested yet.

## A look at it

**Notes:** tags, links to other notes, link cards and a connections strip under every note.

![Notes view showing a note with a tag, a web link card and its connections](docs/screenshots/notes.png)

**Canvas:** notes as cards on a free board; drag from a card's edge to link two notes.

![Canvas view with note cards, tag chips and links between them](docs/screenshots/canvas.png)

**Calendar:** a month view with a dot on every day that has notes, and a one-key daily note.

![Calendar view for November 2026 with today highlighted](docs/screenshots/calendar.png)

**Dark mode:** light, dark, or automatic (it follows macOS). Every screen has both looks.

![Calendar view in dark mode](docs/screenshots/calendar-dark.png)

*The notes in these screenshots are sample content. The Settings pages (appearance, trash, data) are not shown.*

## What it does

**Write**
- Rich-text notes (headings, lists, quotes, code, bold, italic, strikethrough) with autosave
- Select text and a small format bar appears (bold, italic, strike, code, heading, bullet list, quote)
- Paste or drag images in (also straight from Finder); thumbnails are created automatically
- Paste a web address to get a **link card** that opens in your browser with one click
- Tags with colours, shown as chips on notes and canvas cards

**Connect**
- Type `[[` to link to another note or create a new one, with autocomplete
- Links are two-way: every note shows its **connections** underneath
- **Canvases**: free-form boards where notes are cards. Drag from a card's edge to link, arrange freely, and keep several canvases (for example one per project). A canvas never deletes your notes; the Home canvas always shows all of them.

**Find**
- Search as you type, including **Chinese text** (one to two characters too)
- Quick switcher on `⌘K` to jump to any note or create one
- Filter notes by tag

**Plan**
- Month **calendar** with a dot on every day that has notes
- One-key **Today's note** on `⌘D`; Monday-first weeks

**Keep it safe**
- Soft delete: a **Trash** with Restore and Delete forever; notes are purged after 30 days
- Automatic **daily backup** (the last 7 are kept) and a **safety backup before every restore**
- Manual backup (zip with database and images), **restore** from any backup, and export to **Markdown** (with images and `[[links]]`) or **JSON**
- Light, dark, or automatic appearance that follows macOS

**Small and quick**
- About 8 MB on disk, opens in under a second, uses roughly 160 MB of memory
- Works completely offline

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `⌘K` | Quick switcher: jump to a note or create one |
| `⌘D` | Open or create today's note |
| `[[` | Link to a note (autocomplete) |
| `Backspace` on a selected canvas link | Remove that link |

## Install

1. Download the latest `.zip` from the [Releases page](https://github.com/13turtles/2ndbrain/releases), unzip it, and drag **2ndBrain.app** into your Applications folder.
2. The released build is made for **Intel Macs**. Macs with Apple silicon can run it through Rosetta 2, Apple's built-in translation layer (macOS offers to install it the first time if needed). To get a native build, [build it from source](#build-and-run-from-source).

**Opening an unsigned app.** 2ndBrain is not signed with an Apple Developer ID yet, so macOS blocks it the first time. This is expected; nothing is wrong with the file.

1. Double-click **2ndBrain**. macOS shows a warning. Click **Done** (not "Move to Trash").
2. Open **System Settings → Privacy & Security** and scroll down to the **Security** section.
3. Next to the message about "2ndBrain" click **Open Anyway**, then confirm with your password or Touch ID.

After that it opens normally. (On macOS 14 and older, right-clicking the app and choosing **Open** also works.)

## Build and run from source

**You need**
- macOS with the Xcode Command Line Tools (`xcode-select --install`)
- A recent [Node.js](https://nodejs.org) (the project is developed on Node 26)
- [Rust](https://rustup.rs) (stable)

**Run in development**

```bash
git clone https://github.com/13turtles/2ndbrain.git
cd 2ndbrain
npm install
npm run app
```

`npm run app` starts the app with hot reload (it runs `tauri dev`). Quit with `⌘Q`.

**Build the app**

```bash
npm run tauri build -- --bundles app
```

The result is `src-tauri/target/release/bundle/macos/2ndBrain.app`. Drag it into Applications.

**Check the types**

```bash
npx tsc --noEmit
```

**Run the unit tests**

```bash
npm test
```

The tests (in `src/*.test.ts`, run with [Vitest](https://vitest.dev)) cover the logic behind the screens: notes, Trash and search (including Chinese), tags, canvases and links, images, automatic backups and restore, the JSON and Markdown exports, the backup zip, date helpers, web-address cleanup and `[[link]]` parsing. They need no app window. The data code runs against a temporary in-memory database (Node's built-in SQLite) and a pretend file system, so your own notes and files are never touched. Use `npm run test:watch` while you work.

**See the test coverage**

```bash
npm run coverage
```

This prints a table of how much of each file the tests run, and writes a browsable report to `coverage/index.html`. The coverage badge above is updated automatically after every merge to `main`. It counts the logic files (`src/*.ts`) only: the screen components (`App.tsx`, `Editor.tsx` and so on) need an app window and have no unit tests, so they are left out of the number.

## Where your data lives

Everything is stored in one folder:

```
~/Library/Application Support/com.yourname.secondbrain/
├── 2ndbrain.db          your notes, links, tags (SQLite)
├── assets/              images: originals/ and thumbs/
├── auto-backups/        one backup a day, the last 7
└── safety-backups/      a backup before every restore, the last 5
```

The development version and the built app use the **same** folder, so quit one before opening the other.

> **Contributors, please do not change the app identifier** (`com.yourname.secondbrain` in `src-tauri/tauri.conf.json`). It names the data folder above, and changing it would leave existing notes behind.

## How it is built

| Part | Technology |
|---|---|
| Shell | [Tauri 2](https://tauri.app) (Rust) |
| UI | React 19, TypeScript, Tailwind CSS 4 |
| Editor | [TipTap](https://tiptap.dev) 3 with custom `[[link]]` and link-card extensions |
| Canvas | [React Flow](https://reactflow.dev) |
| Storage | SQLite through the Tauri SQL plugin |
| Search | SQLite FTS5 with the `trigram` tokenizer (handles Chinese substrings) |
| Zip files | [fflate](https://github.com/101arrowz/fflate) |

**Data model in one paragraph:** everything is a *node* (today only notes) and relationships are undirected *edges*. Rich text is stored as TipTap JSON plus a plain-text copy for search. IDs are UUIDs and every record has timestamps, so syncing could be added later.

**Project layout**

```
src/
  App.tsx           sidebar, notes view, Settings, theme
  Editor.tsx        TipTap editor, [[ autocomplete, format bar, drops
  Canvas.tsx        React Flow canvases
  Calendar.tsx      month view and daily notes
  QuickSwitcher.tsx ⌘K switcher
  Data.tsx          backup, restore, export page
  backups.ts        automatic, safety and restore logic
  exporter.ts       Markdown, JSON and backup zip
  db.ts, notes.ts, graph.ts, tags.ts, links.ts, assets.ts   data layer
  tokens.css        design tokens (light and dark)
src-tauri/          Rust shell, config, icons
```

## Design

The look is inspired by the [Chinese Color Atlas](https://chinesecoloratlas.com): vermilion (朱红) as the accent on a moon-white (月白) ground, with a deep slate for dark mode. Colours, type and spacing are defined once as design tokens in `src/tokens.css` and exposed to Tailwind, so a screen should never hard-code a colour.

## Roadmap

Ideas that are parked for now, in no particular order:

- Hierarchical tags (parent and child)
- Date ranges on notes
- HEIC image support
- A daily almanac view next to the calendar
- Signed and notarised releases

## Contributing

**Contributions are welcome**, whether that is a bug report, an idea, a fix, or a new feature.

- **Found a bug or have an idea?** Open an issue. For bugs, say what you did, what you expected, what happened, and your macOS version. A screenshot helps.
- **Want to change something?** For anything bigger than a small fix, please open an issue first so we can agree on the direction. The app is deliberately small and light, so features that add weight or need the network are unlikely to fit.
- **Send a pull request** from a branch, keep it focused on one thing, and make sure `npx tsc --noEmit` and `npm test` pass and the app still runs with `npm run app`. Please add or update a test when you change logic that has one. Every pull request runs the type check and the tests automatically on GitHub; a green tick means both passed.
- **Using an AI coding assistant?** Point it to [AGENTS.md](AGENTS.md): it lists the commands, the rules and the known pitfalls of this project.

**Guidelines**
- Keep it **local-first**: no network calls, no accounts, no telemetry.
- **Never lose data.** Anything that touches the database or the files needs a way back (see the safety backup that restore creates first).
- Use the **design tokens** (`bg-surface`, `text-muted`, `border-border` and so on), not raw colours, and check both light and dark mode.
- Prefer small, readable changes over clever ones.

New to Tauri, React or Rust? That is fine. Say so in your issue or pull request and ask questions.

## License

[MIT](LICENSE) © 2026 Anna-Barbara Merkel. You may use, change and distribute this software, including commercially, as long as the copyright notice and license text stay with it. It is provided as is, without warranty or liability.
