import { useEffect, useRef, useState } from "react";
import Canvas from "./Canvas";
import Editor from "./Editor";
import QuickSwitcher from "./QuickSwitcher";
import { autoBackupIfDue } from "./backups";
import Calendar from "./Calendar";
import Data from "./Data";
import { createEdge, deleteEdge, linkedNotes, type LinkedNote } from "./graph";
import { findNoteIdByTitle, syncTextLinks } from "./links";
import { resolveImages } from "./assets";
import { prettyDate, todayIso } from "./dates";
import {
  createNote,
  findDaily,
  listNotes,
  listTrash,
  purgeExpired,
  purgeNote,
  restoreNote,
  searchNotes,
  setNoteDate,
  softDeleteNote,
  updateNote,
  type Note,
} from "./notes";
import {
  addTagToNote,
  allTagNames,
  listTags,
  noteIdsWithTag,
  removeTagFromNote,
  tagsForNote,
  type Tag,
  type TagCount,
} from "./tags";

type Draft = { id: string; title: string; content: string; plain_text: string };
type View = "canvas" | "notes" | "calendar" | "trash" | "data" | "settings";

const Dot = ({ color }: { color: string | null }) => (
  <span
    style={{
      display: "inline-block",
      width: 8,
      height: 8,
      borderRadius: "50%",
      background: color ?? "var(--muted)",
    }}
  />
);

export default function App() {
  const [view, setView] = useState<View>("canvas");
  const [canvasKey, setCanvasKey] = useState(0);
  const [notes, setNotes] = useState<Note[]>([]);
  const [trash, setTrash] = useState<Note[]>([]);
  const [selected, setSelected] = useState<Note | null>(null);
  const [preview, setPreview] = useState<Note | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Note[] | null>(null);
  const [tagList, setTagList] = useState<TagCount[]>([]);
  const [tagNames, setTagNames] = useState<string[]>([]);
  const [noteTags, setNoteTags] = useState<Tag[]>([]);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [tagNoteIds, setTagNoteIds] = useState<Set<string> | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [calendarKey, setCalendarKey] = useState(0);
  const [themePref, setThemePref] = useState<"auto" | "light" | "dark">(() => {
    let pref: "auto" | "light" | "dark" = "auto";
    try {
      const saved = localStorage.getItem("2ndbrain.theme");
      if (saved === "light" || saved === "dark" || saved === "auto") pref = saved;
    } catch {
      /* ignore */
    }
    const sys = window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme =
      pref === "dark" || (pref === "auto" && sys) ? "dark" : "light";
    return pref;
  });
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches
  );
  const dark = themePref === "auto" ? systemDark : themePref === "dark";
  const [connections, setConnections] = useState<LinkedNote[]>([]);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [linkInput, setLinkInput] = useState("");

  const searchRef = useRef<HTMLInputElement>(null);
  const cur = useRef<Draft | null>(null);
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  const runSearch = async (q: string) => {
    setQuery(q);
    setResults(q.trim() ? await searchNotes(q.trim()) : null);
  };

  const refresh = async () => {
    const list = await listNotes();
    setNotes(list);
    return list;
  };

  const refreshTrash = async () => {
    const list = await listTrash();
    setTrash(list);
    return list;
  };

  const loadConnections = async (id: string, text: string) => {
    const missing = await syncTextLinks(id, text);
    setUnresolved(missing);
    setConnections(await linkedNotes(id));
  };

  const applyTagFilter = async (id: string | null) => {
    setActiveTag(id);
    setTagNoteIds(id ? new Set(await noteIdsWithTag(id)) : null);
  };

  const refreshTags = async () => {
    const list = await listTags();
    setTagList(list);
    setTagNames(await allTagNames());
    if (activeTag && !list.some((t) => t.id === activeTag)) {
      await applyTagFilter(null);
    } else if (activeTag) {
      await applyTagFilter(activeTag);
    }
  };

  const flush = async () => {
    window.clearTimeout(timer.current);
    if (!dirty.current || !cur.current) return;
    dirty.current = false;
    const d = cur.current;
    await updateNote(d.id, d);
    setStatus("Saved");
    await refresh();
    await loadConnections(d.id, d.plain_text);
  };

  const queueSave = (patch: Partial<Draft>) => {
    if (!cur.current) return;
    cur.current = { ...cur.current, ...patch };
    dirty.current = true;
    setStatus("Saving…");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 600);
  };

    const select = async (note: Note | null) => {
    await flush();
    let shown: Note | null = note;
    if (note) {
      const content = note.content ? await resolveImages(note.content) : null;
      shown = { ...note, content };
      cur.current = {
        id: note.id,
        title: note.title,
        content: note.content ?? "",
        plain_text: note.plain_text,
      };
      setTitle(note.title);
      setNoteTags(await tagsForNote(note.id));
      await loadConnections(note.id, note.plain_text);
    } else {
      cur.current = null;
      setTitle("");
      setNoteTags([]);
      setConnections([]);
      setUnresolved([]);
    }
    setTagInput("");
    setLinkInput("");
    setStatus("");
    setSelected(shown);
  };

  const newNote = async () => {
    await flush();
    const note = await createNote("");
    await refresh();
    if (view === "canvas") {
      setCanvasKey((k) => k + 1);
      return;
    }
    await select(note);
  };

  const removeNote = async () => {
    if (!selected) return;
    dirty.current = false;
    window.clearTimeout(timer.current);
    await softDeleteNote(selected.id);
    const list = await refresh();
    await refreshTrash();
    await refreshTags();
    await select(list[0] ?? null);
  };

  const lastMainView = useRef<View>("notes");

  const switchView = async (v: View) => {
    await flush();
    if (v !== "settings" && v !== "trash" && v !== "data") lastMainView.current = v;
    setView(v);
    setConfirmId(null);
    setPreview(null);
    if (v === "trash") await refreshTrash();
    if (v === "canvas") setCanvasKey((k) => k + 1);
    if (v === "calendar") setCalendarKey((k) => k + 1);
  };

  const openFromCanvas = async (id: string) => {
    const list = await refresh();
    const note = list.find((n) => n.id === id) ?? null;
    setView("notes");
    if (note) await select(note);
  };

    const openFromSwitcher = async (note: Note) => {
    setSwitcherOpen(false);
    await flush();
    await refresh();
    setView("notes");
    setQuery("");
    setResults(null);
    await applyTagFilter(null);
    await select(note);
  };

  const createFromSwitcher = async (name: string) => {
    setSwitcherOpen(false);
    await flush();
    const note = await createNote(name);
    await refresh();
    setView("notes");
    setQuery("");
    setResults(null);
    await applyTagFilter(null);
    await select(note);
  };

    const changeDate = async (value: string) => {
    if (!selected) return;
    const date = value || null;
    await setNoteDate(selected.id, date);
    setSelected({ ...selected, date_start: date });
    await refresh();
    setCalendarKey((k) => k + 1);
  };

  const createOnDate = async (date: string) => {
    await flush();
    const note = await createNote("", date);
    await refresh();
    setView("notes");
    await select(note);
  };

  const openToday = async () => {
    await flush();
    const iso = todayIso();
    const title = prettyDate(iso);
    let note = await findDaily(iso, title);
    if (!note) note = await createNote(title, iso);
    await refresh();
    setCalendarKey((k) => k + 1);
    setView("notes");
    setQuery("");
    setResults(null);
    await applyTagFilter(null);
    await select(note);
  };

  const restore = async (id: string) => {
    await restoreNote(id);
    setPreview(null);
    await refreshTrash();
    await refresh();
    await refreshTags();
  };

  const purge = async (id: string) => {
    if (confirmId !== id) {
      setConfirmId(id);
      return;
    }
    await purgeNote(id);
    setConfirmId(null);
    setPreview(null);
    await refreshTrash();
  };

  const addTag = async () => {
    if (!selected || !tagInput.trim()) return;
    await addTagToNote(selected.id, tagInput);
    setTagInput("");
    setNoteTags(await tagsForNote(selected.id));
    await refreshTags();
  };

  const removeTag = async (tagId: string) => {
    if (!selected) return;
    await removeTagFromNote(selected.id, tagId);
    setNoteTags(await tagsForNote(selected.id));
    await refreshTags();
  };

  const openById = async (id: string) => {
    const list = await refresh();
    const note = list.find((n) => n.id === id);
    if (note) await select(note);
  };

  const removeLink = async (edgeId: string) => {
    if (!selected) return;
    await deleteEdge(edgeId);
    setConnections(await linkedNotes(selected.id));
  };

  const linkTo = async (rawTitle: string) => {
    const t = rawTitle.trim();
    if (!selected || !t) return;
    await flush();
    let id = await findNoteIdByTitle(t);
    if (!id) {
      const created = await createNote(t);
      id = created.id;
      await refresh();
    }
    await createEdge(selected.id, id);
    setLinkInput("");
    await loadConnections(
      selected.id,
      cur.current?.plain_text ?? selected.plain_text
    );
  };

  useEffect(() => {
    (async () => {
      await purgeExpired();
      void autoBackupIfDue();
      const list = await refresh();
      await refreshTrash();
      await refreshTags();
      if (list[0]) await select(list[0]);
    })();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSwitcherOpen((o) => !o);
      } else if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        void openToday();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try {
      localStorage.setItem("2ndbrain.theme", themePref);
    } catch {
      /* ignore */
    }
  }, [dark, themePref]);

  const visibleNotes = (results ?? notes).filter(
    (n) => !tagNoteIds || tagNoteIds.has(n.id)
  );

  const tab = (v: View, label: string) => (
    <button
      className={`px-1 py-1.5 text-tab ${
        view === v ? "font-semibold" : "text-muted"
      }`}
      style={{
        borderBottom:
          view === v ? "2px solid var(--accent)" : "2px solid transparent",
      }}
      onClick={() => switchView(v)}
    >
      {label}
    </button>
  );

  const inSettings =
    view === "settings" || view === "trash" || view === "data";
  const btn = "h-9 rounded-sm px-3.5 text-body";
  const btnPrimary = `${btn} bg-accent-strong text-white hover:brightness-90`;
  const btnAccent = `${btn} border border-accent-text text-accent-text`;
  const btnNeutral = `${btn} border border-border`;
  const btnSmall = "h-7 rounded-sm border px-2 text-caption";
  const field =
    "h-9 rounded-sm border border-border bg-surface px-3 text-body outline-none focus:border-accent";

  return (
    <div className="flex h-screen bg-bg text-text">
      <aside className="flex w-70 flex-col border-r border-border bg-side">
        {inSettings ? (
          <div className="px-5 py-4">
            <button
              className="mb-3 text-caption capitalize text-muted hover:underline"
              onClick={() => switchView(lastMainView.current)}
            >
              ← Back to {lastMainView.current}
            </button>
            <div className="mb-2 text-title font-bold">Settings</div>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {tab("settings", "Appearance")}
              {tab("trash", "Trash")}
              {tab("data", "Data")}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-x-5 gap-y-2 px-5 py-4">
              {tab("canvas", "Canvas")}
              {tab("notes", "Notes")}
              {tab("calendar", "Calendar")}
            </div>
            <div className="flex flex-col items-start gap-2.5 px-5 pb-3">
              <button className={btnAccent} onClick={openToday}>
                Today's note <span className="text-muted">⌘D</span>
              </button>
              {view !== "calendar" && (
                <button className={btnPrimary} onClick={newNote}>
                  New note
                </button>
              )}
            </div>
          </>
        )}

        {view === "notes" && (
          <div className="relative px-5 pb-3">
            <input
              ref={searchRef}
              className={`${field} w-full pr-9`}
              placeholder="Search notes"
              value={query}
              onChange={(e) => runSearch(e.target.value)}
              onKeyDown={(e) => {
                // Escape clears the whole search at once.
                if (e.key === "Escape" && query && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  runSearch("");
                }
              }}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                title="Clear search"
                className="absolute right-7 top-1.5 flex h-6 w-6 items-center justify-center rounded-full text-muted hover:bg-side hover:text-text"
                onClick={() => {
                  runSearch("");
                  searchRef.current?.focus();
                }}
              >
                ×
              </button>
            )}
          </div>
        )}

        {view === "notes" && tagList.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-5 pb-3">
            {tagList.map((t) => (
              <button
                key={t.id}
                className="flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-caption"
                style={{
                  borderColor: t.color ?? "var(--muted)",
                  background:
                    activeTag === t.id ? "var(--surface)" : "transparent",
                }}
                onClick={() => applyTagFilter(activeTag === t.id ? null : t.id)}
              >
                <Dot color={t.color} />
                {t.name} <span className="text-muted">{t.count}</span>
              </button>
            ))}
            {activeTag && (
              <button
                className="px-2 text-caption underline"
                onClick={() => applyTagFilter(null)}
              >
                Clear
              </button>
            )}
          </div>
        )}

        {view === "canvas" && (
          <div className="flex-1 overflow-auto px-5 py-3 text-body text-muted">
            <p>Double-click a card to open it.</p>
            <p className="mt-2">
              Drag from the dot on a card's edge to another card to link them.
            </p>
            <p className="mt-2">Select a link and press Backspace to remove it.</p>
          </div>
        )}

        {view === "calendar" && (
          <div className="flex-1 overflow-auto px-5 py-3 text-body text-muted">
            <p>Click a day to see its notes.</p>
            <p className="mt-2">Set a note's date in its header.</p>
          </div>
        )}

        {view === "notes" && (
          <ul className="flex-1 overflow-auto">
            {visibleNotes.length === 0 && (
              <li className="px-5 py-2 text-body text-muted">No notes found.</li>
            )}
            {visibleNotes.map((n) => (
              <li key={n.id} className="border-b border-border">
                <button
                  className="w-full py-2.5 pl-4.25 pr-5 text-left"
                  style={{
                    background:
                      selected?.id === n.id
                        ? "var(--surface-sel)"
                        : "transparent",
                    borderLeft:
                      selected?.id === n.id
                        ? "3px solid var(--accent)"
                        : "3px solid transparent",
                  }}
                  onClick={() => select(n)}
                >
                  <div className="truncate font-semibold">
                    {n.title || "Untitled"}
                  </div>
                  <div className="truncate text-[13px] text-muted">
                    {n.plain_text || "Empty note"}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}

        {view === "trash" && (
          <ul className="flex-1 overflow-auto">
            {trash.length === 0 && (
              <li className="px-5 py-2 text-body text-muted">Trash is empty.</li>
            )}
            {trash.map((n) => (
              <li
                key={n.id}
                className="cursor-pointer border-b border-border px-5 py-2.5"
                style={{
                  background:
                    preview?.id === n.id
                      ? "var(--surface-sel)"
                      : "transparent",
                }}
                onClick={() => setPreview(n)}
              >
                <div className="truncate font-semibold">
                  {n.title || "Untitled"}
                </div>
                <div className="text-caption text-muted">
                  Deleted {new Date(n.deleted_at ?? 0).toLocaleDateString()}
                </div>
                <div className="mt-1.5 flex gap-2">
                  <button
                    className={`${btnSmall} border-border`}
                    onClick={(e) => {
                      e.stopPropagation();
                      restore(n.id);
                    }}
                  >
                    Restore
                  </button>
                  <button
                    className={`${btnSmall} border-accent-text text-accent-text`}
                    onClick={(e) => {
                      e.stopPropagation();
                      purge(n.id);
                    }}
                  >
                    {confirmId === n.id
                      ? "Click again to confirm"
                      : "Delete forever"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {!inSettings && (
          <div className="border-t border-border px-5 py-3.5">
            <button className={btnNeutral} onClick={() => switchView("settings")}>
              Settings
            </button>
          </div>
        )}
      </aside>

      <main
        className={
          view === "canvas" ? "min-w-0 flex-1" : "flex-1 overflow-auto bg-bg px-14 py-10"
        }
      >
        {view === "canvas" && (
          <Canvas onOpen={openFromCanvas} refreshKey={canvasKey} />
        )}

        {view === "calendar" && (
          <Calendar
            refreshKey={calendarKey}
            onOpen={openFromCanvas}
            onCreate={createOnDate}
          />
        )}

        {view === "data" && <Data />}

        {view === "settings" && (
          <div className="max-w-xl">
            <h1 className="text-title font-bold">Appearance</h1>
            <p className="mt-2 text-muted">
              Auto follows your Mac's light or dark setting.
            </p>
            <div className="mt-5 inline-flex gap-2">
              {(["auto", "light", "dark"] as const).map((m) => (
                <button
                  key={m}
                  className={
                    themePref === m ? btnPrimary : btnNeutral
                  }
                  onClick={() => setThemePref(m)}
                >
                  {m === "auto" ? "Auto" : m === "light" ? "Light" : "Dark"}
                </button>
              ))}
            </div>
          </div>
        )}

        {view === "trash" &&
          (preview ? (
            <div className="max-w-3xl">
              <h1 className="text-title font-bold">
                {preview.title || "Untitled"}
              </h1>
              <p className="mt-4 whitespace-pre-wrap leading-[1.7]">
                {preview.plain_text || "Empty note"}
              </p>
            </div>
          ) : (
            <p className="text-muted">
              Select a note to preview it. Notes in the trash are deleted
              permanently after 30 days.
            </p>
          ))}

        {view === "notes" &&
          (selected ? (
            <div className="max-w-3xl">
              <div className="flex items-center gap-3">
                <input
                  className="w-full bg-transparent text-title font-bold outline-none"
                  placeholder="Untitled"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    queueSave({ title: e.target.value });
                  }}
                />
                <span className="text-caption text-muted">{status}</span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {noteTags.map((t) => (
                  <span
                    key={t.id}
                    className="flex items-center gap-1 rounded-full bg-side px-2.5 py-0.5 text-caption"
                  >
                    <Dot color={t.color} />
                    {t.name}
                    <button
                      aria-label={`Remove ${t.name}`}
                      className="text-muted"
                      onClick={() => removeTag(t.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  list="tag-names"
                  className={`${field} w-44`}
                  placeholder="Add tag, press Enter"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTag();
                    }
                  }}
                />
                <datalist id="tag-names">
                  {tagNames.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
                <input
                  type="date"
                  className={field}
                  title="Note date"
                  value={selected.date_start ?? ""}
                  onChange={(e) => changeDate(e.target.value)}
                />
                <button className={`${btnNeutral} ml-auto`} onClick={removeNote}>
                  Delete
                </button>
              </div>

              <div className="mt-5">
                <Editor
                  key={selected.id}
                  note={selected}
                  onChange={(json, text) =>
                    queueSave({ content: json, plain_text: text })
                  }
                />
              </div>

              <div className="mt-8 rounded-lg bg-surface p-4">
                <div className="mb-2 text-caption uppercase tracking-[0.08em] text-muted">
                  Connections
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {connections.map((c) => (
                    <span
                      key={c.edge_id}
                      className="flex items-center gap-1 rounded-full border border-link bg-card px-2.5 py-0.5 text-body"
                    >
                      <button onClick={() => openById(c.id)}>
                        {c.title || "Untitled"}
                      </button>
                      <button
                        aria-label="Remove link"
                        className="text-muted"
                        onClick={() => removeLink(c.edge_id)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {unresolved.map((t) => (
                    <button
                      key={t}
                      className="rounded-full border border-dashed border-accent-text px-2.5 py-0.5 text-body text-accent-text"
                      onClick={() => linkTo(t)}
                    >
                      Create “{t}”
                    </button>
                  ))}
                  <input
                    list="note-titles"
                    className={`${field} w-56`}
                    placeholder="Link to a note, press Enter"
                    value={linkInput}
                    onChange={(e) => setLinkInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        linkTo(linkInput);
                      }
                    }}
                  />
                  <datalist id="note-titles">
                    {notes
                      .filter((n) => n.id !== selected.id && n.title)
                      .map((n) => (
                        <option key={n.id} value={n.title} />
                      ))}
                  </datalist>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-muted">Select or create a note.</p>
          ))}
      </main>
      {switcherOpen && (
        <QuickSwitcher
          onClose={() => setSwitcherOpen(false)}
          onOpen={openFromSwitcher}
          onCreate={createFromSwitcher}
        />
      )}
    </div>
  );
}
