import { useEffect, useRef, useState } from "react";
import Canvas from "./Canvas";
import Editor from "./Editor";
import {
  createNote,
  listNotes,
  listTrash,
  purgeExpired,
  purgeNote,
  restoreNote,
  softDeleteNote,
  updateNote,
  type Note,
} from "./notes";

type Draft = { id: string; title: string; content: string; plain_text: string };
type View = "canvas" | "notes" | "trash";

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

  const cur = useRef<Draft | null>(null);
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);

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

  const flush = async () => {
    window.clearTimeout(timer.current);
    if (!dirty.current || !cur.current) return;
    dirty.current = false;
    const d = cur.current;
    await updateNote(d.id, d);
    setStatus("Saved");
    await refresh();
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
    if (note) {
      cur.current = {
        id: note.id,
        title: note.title,
        content: note.content ?? "",
        plain_text: note.plain_text,
      };
      setTitle(note.title);
    } else {
      cur.current = null;
      setTitle("");
    }
    setStatus("");
    setSelected(note);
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
    await select(list[0] ?? null);
  };

  const switchView = async (v: View) => {
    await flush();
    setView(v);
    setConfirmId(null);
    setPreview(null);
    if (v === "trash") await refreshTrash();
    if (v === "canvas") setCanvasKey((k) => k + 1);
  };

  const openFromCanvas = async (id: string) => {
    const list = await refresh();
    const note = list.find((n) => n.id === id) ?? null;
    setView("notes");
    if (note) await select(note);
  };

  const restore = async (id: string) => {
    await restoreNote(id);
    setPreview(null);
    await refreshTrash();
    await refresh();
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

  useEffect(() => {
    (async () => {
      await purgeExpired();
      const list = await refresh();
      await refreshTrash();
      if (list[0]) await select(list[0]);
    })();
  }, []);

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
        className="flex w-64 flex-col border-r"
        style={{ borderColor: "var(--tea)" }}
      >
        <div className="flex items-center justify-between p-3">
          <div className="flex gap-2">
            {tab("canvas", "Canvas")}
            {tab("notes", "Notes")}
            {tab("trash", "Trash")}
          </div>
        </div>
        {view !== "trash" && (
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

        {view === "canvas" && (
          <div className="flex-1 overflow-auto p-3 text-sm opacity-80">
            <p>Double-click a card to open it.</p>
            <p className="mt-2">
              Drag from the dot on a card's edge to another card to link them.
            </p>
            <p className="mt-2">Select a link and press Backspace to remove it.</p>
          </div>
        )}

        {view === "notes" && (
          <ul className="flex-1 overflow-auto">
            {notes.map((n) => (
              <li key={n.id}>
                <button
                  className="w-full px-3 py-2 text-left"
                  style={{
                    background:
                      selected?.id === n.id
                        ? "rgba(255,255,255,0.6)"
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
                      ? "rgba(255,255,255,0.6)"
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
      </aside>

      <main
        className={
          view === "canvas" ? "min-w-0 flex-1" : "flex-1 overflow-auto p-6"
        }
        style={{
          background: view === "canvas" ? undefined : "rgba(255,255,255,0.5)",
        }}
      >
        {view === "canvas" && (
          <Canvas onOpen={openFromCanvas} refreshKey={canvasKey} />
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
                <button
                  className="rounded border px-2 py-1 text-sm"
                  style={{ borderColor: "var(--tea)" }}
                  onClick={removeNote}
                >
                  Delete
                </button>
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
            </>
          ) : (
            <p className="opacity-60">Select or create a note.</p>
          ))}
      </main>
    </div>
  );
}
