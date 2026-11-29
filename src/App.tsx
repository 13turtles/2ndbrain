import { useEffect, useRef, useState } from "react";
import Canvas from "./Canvas";
import Editor from "./Editor";
import QuickSwitcher from "./QuickSwitcher";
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
type View = "canvas" | "notes" | "calendar" | "trash" | "data";

const Dot = ({ color }: { color: string | null }) => (
  <span
    style={{
      display: "inline-block",
      width: 8,
      height: 8,
      borderRadius: "50%",
      background: color ?? "var(--tea)",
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
    const [dark, setDark] = useState<boolean>(() => {
    let isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    try {
      const saved = localStorage.getItem("2ndbrain.theme");
      if (saved) isDark = saved === "dark";
    } catch {
      /* ignore */
    }
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    return isDark;
  });
  const [connections, setConnections] = useState<LinkedNote[]>([]);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [linkInput, setLinkInput] = useState("");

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

  const switchView = async (v: View) => {
    await flush();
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
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try {
      localStorage.setItem("2ndbrain.theme", dark ? "dark" : "light");
    } catch {
      /* ignore */
    }
  }, [dark]);

  const visibleNotes = (results ?? notes).filter(
    (n) => !tagNoteIds || tagNoteIds.has(n.id)
  );

  const tab = (v: View, label: string) => (
    <button
      className="px-2 pb-1 font-medium"
      style={{
        borderBottom:
          view === v ? "2px solid var(--vermilion)" : "2px solid transparent",
      }}
      onClick={() => switchView(v)}
    >
      {label}
    </button>
  );

  return (
    <div className="flex h-screen">
      <aside
        className="flex w-72 flex-col border-r"
        style={{ borderColor: "var(--tea)" }}
      >
        <div className="flex items-center justify-between p-3">
          <div className="flex flex-wrap gap-x-2 gap-y-1">
            {tab("canvas", "Canvas")}
            {tab("notes", "Notes")}
            {tab("calendar", "Calendar")}
            {tab("trash", "Trash")}
            {tab("data", "Data")}
          </div>
        </div>
        <div className="px-3 pb-2">
          <button
            className="rounded border px-3 py-1 text-sm"
            style={{ borderColor: "var(--vermilion)", color: "var(--vermilion)" }}
            onClick={openToday}
          >
            Today's note <span className="opacity-60">⌘D</span>
          </button>
        </div>
        {view !== "trash" && view !== "calendar" && view !== "data" && ( 
          <div className="px-3 pb-2">
            <button
              className="rounded px-3 py-1 text-sm text-white"
              style={{ background: "var(--vermilion)" }}
              onClick={newNote}
            >
              New note
            </button>
          </div>
        )}

        {view === "notes" && (
          <div className="px-3 pb-2">
            <input
              className="w-full rounded border bg-surface px-2 py-1 text-sm outline-none"
              style={{ borderColor: "var(--tea)" }}
              placeholder="Search notes"
              value={query}
              onChange={(e) => runSearch(e.target.value)}
            />
          </div>
        )}

        {view === "notes" && tagList.length > 0 && (
          <div className="flex flex-wrap gap-1 px-3 pb-2">
            {tagList.map((t) => (
              <button
                key={t.id}
                className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
                style={{
                  borderColor: t.color ?? "var(--tea)",
                  background:
                    activeTag === t.id ? "var(--surface)" : "transparent",
                }}
                onClick={() => applyTagFilter(activeTag === t.id ? null : t.id)}
              >
                <Dot color={t.color} />
                {t.name} <span className="opacity-60">{t.count}</span>
              </button>
            ))}
            {activeTag && (
              <button
                className="px-2 text-xs underline"
                onClick={() => applyTagFilter(null)}
              >
                Clear
              </button>
            )}
          </div>
        )}

        {view === "canvas" && (
          <div className="flex-1 overflow-auto p-3 text-sm opacity-80">
            <p>Double-click a card to open it.</p>
            <p className="mt-2">
              Drag from the dot on a card's edge to another card to link them.
            </p>
            <p className="mt-2">Select a link and press Backspace to remove it.</p>
          </div>
        )}

        {view === "calendar" && (
          <div className="flex-1 overflow-auto p-3 text-sm opacity-80">
            <p>Click a day to see its notes.</p>
            <p className="mt-2">Set a note's date in its header.</p>
          </div>
        )}

        {view === "data" && <Data />}

        {view === "notes" && (
          <ul className="flex-1 overflow-auto">
            {visibleNotes.length === 0 && (
              <li className="px-3 py-2 text-sm opacity-60">No notes found.</li>
            )}
            {visibleNotes.map((n) => (
              <li key={n.id}>
                <button
                  className="w-full px-3 py-2 text-left"
                  style={{
                    background:
                      selected?.id === n.id
                        ? "var(--surface-sel)"
                        : "transparent",
                  }}
                  onClick={() => select(n)}
                >
                  <div className="truncate font-medium">
                    {n.title || "Untitled"}
                  </div>
                  <div className="truncate text-xs opacity-70">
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
              <li className="px-3 py-2 text-sm opacity-60">Trash is empty.</li>
            )}
            {trash.map((n) => (
              <li
                key={n.id}
                className="cursor-pointer px-3 py-2"
                style={{
                  background:
                    preview?.id === n.id
                      ? "var(--surface-sel)"
                      : "transparent",
                }}
                onClick={() => setPreview(n)}
              >
                <div className="truncate font-medium">
                  {n.title || "Untitled"}
                </div>
                <div className="text-xs opacity-70">
                  Deleted {new Date(n.deleted_at ?? 0).toLocaleDateString()}
                </div>
                <div className="mt-1 flex gap-2 text-xs">
                  <button
                    className="rounded border px-2 py-0.5"
                    style={{ borderColor: "var(--jade)", color: "var(--jade)" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      restore(n.id);
                    }}
                  >
                    Restore
                  </button>
                  <button
                    className="rounded border px-2 py-0.5"
                    style={{
                      borderColor: "var(--vermilion)",
                      color: "var(--vermilion)",
                    }}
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
        <div
          className="border-t p-3"
          style={{ borderColor: "var(--tea)" }}
        >
          <button
            className="rounded border px-3 py-1 text-sm"
            style={{ borderColor: "var(--tea)" }}
            onClick={() => setDark((d) => !d)}
          >
            {dark ? "Light mode" : "Dark mode"}
          </button>
        </div>
      </aside>

      <main
        className={
          view === "canvas" ? "min-w-0 flex-1" : "flex-1 overflow-auto p-6"
        }
        style={{
          background: view === "canvas" ? undefined : "var(--surface-soft)",
        }}
      >
        {view === "canvas" && (
          <Canvas
            onOpen={openFromCanvas}
            refreshKey={canvasKey}
            dark={dark}
          />
        )}

        {view === "calendar" && (
          <Calendar
            refreshKey={calendarKey}
            onOpen={openFromCanvas}
            onCreate={createOnDate}
          />
        )}

        {view === "trash" &&
          (preview ? (
            <>
              <h1 className="text-2xl font-medium">
                {preview.title || "Untitled"}
              </h1>
              <p className="mt-4 whitespace-pre-wrap">
                {preview.plain_text || "Empty note"}
              </p>
            </>
          ) : (
            <p className="opacity-60">
              Select a note to preview it. Notes in the trash are deleted
              permanently after 30 days.
            </p>
          ))}

        {view === "notes" &&
          (selected ? (
            <>
              <div className="flex items-center gap-3">
                <input
                  className="w-full bg-transparent text-2xl font-medium outline-none"
                  placeholder="Untitled"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    queueSave({ title: e.target.value });
                  }}
                />
                <span className="text-xs opacity-60">{status}</span>
                <input
                  type="date"
                  className="rounded border bg-surface px-2 py-0.5 text-xs outline-none"
                  style={{ borderColor: "var(--tea)" }}
                  title="Note date"
                  value={selected.date_start ?? ""}
                  onChange={(e) => changeDate(e.target.value)}
                />
                <button
                  className="rounded border px-2 py-1 text-sm"
                  style={{ borderColor: "var(--tea)" }}
                  onClick={removeNote}
                >
                  Delete
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {noteTags.map((t) => (
                  <span
                    key={t.id}
                    className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
                    style={{ borderColor: t.color ?? "var(--tea)" }}
                  >
                    <Dot color={t.color} />
                    {t.name}
                    <button
                      aria-label={`Remove ${t.name}`}
                      className="opacity-60"
                      onClick={() => removeTag(t.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  list="tag-names"
                  className="rounded border bg-surface px-2 py-0.5 text-xs outline-none"
                  style={{ borderColor: "var(--tea)" }}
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
              </div>

              <div className="mt-4">
                <Editor
                  key={selected.id}
                  note={selected}
                  onChange={(json, text) =>
                    queueSave({ content: json, plain_text: text })
                  }
                />
              </div>

              <div
                className="mt-6 border-t pt-3"
                style={{ borderColor: "var(--tea)" }}
              >
                <div className="mb-2 text-xs uppercase tracking-wide opacity-60">
                  Connections
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {connections.map((c) => (
                    <span
                      key={c.edge_id}
                      className="flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5 text-sm"
                      style={{ borderColor: "var(--jade)" }}
                    >
                      <button onClick={() => openById(c.id)}>
                        {c.title || "Untitled"}
                      </button>
                      <button
                        aria-label="Remove link"
                        className="opacity-60"
                        onClick={() => removeLink(c.edge_id)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {unresolved.map((t) => (
                    <button
                      key={t}
                      className="rounded-full border border-dashed px-2 py-0.5 text-sm"
                      style={{
                        borderColor: "var(--vermilion)",
                        color: "var(--vermilion)",
                      }}
                      onClick={() => linkTo(t)}
                    >
                      Create “{t}”
                    </button>
                  ))}
                  <input
                    list="note-titles"
                    className="rounded border bg-surface px-2 py-0.5 text-sm outline-none"
                    style={{ borderColor: "var(--tea)" }}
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
            </>
          ) : (
            <p className="opacity-60">Select or create a note.</p>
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
