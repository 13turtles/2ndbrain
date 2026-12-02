import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { listNotes, searchNotes, type Note } from "./notes";

type Props = {
  onClose: () => void;
  onOpen: (note: Note) => void;
  onCreate: (title: string) => void;
};

export default function QuickSwitcher({ onClose, onOpen, onCreate }: Props) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Note[]>([]);
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const t = q.trim();
      const list = t ? await searchNotes(t) : await listNotes();
      if (!cancelled) {
        setItems(list.slice(0, 8));
        setIdx(0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [q]);

  const canCreate = q.trim().length > 0;
  const total = items.length + (canCreate ? 1 : 0);

  const choose = (i: number) => {
    if (i < items.length) onOpen(items[i]);
    else if (canCreate) onCreate(q.trim());
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIdx((i) => Math.min(i + 1, total - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (total > 0) choose(idx);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-24"
      style={{ background: "rgba(42, 46, 55, 0.35)" }}
      onClick={onClose}
    >
      <div
        className="w-lg overflow-hidden rounded-lg border border-border bg-surface shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative">
          <input
            ref={inputRef}
            className="h-12 w-full border-b border-border bg-transparent pl-4 pr-11 text-body outline-none"
            placeholder="Jump to a note, or type a new title…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
          />
          {q && (
            <button
              type="button"
              aria-label="Clear"
              title="Clear"
              className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full text-muted hover:bg-side hover:text-text"
              onClick={() => {
                setQ("");
                inputRef.current?.focus();
              }}
            >
              ×
            </button>
          )}
        </div>
        <ul>
          {items.map((n, i) => (
            <li
              key={n.id}
              className="cursor-pointer px-4 py-2"
              style={{ background: i === idx ? "var(--side)" : "transparent" }}
              onMouseEnter={() => setIdx(i)}
              onClick={() => choose(i)}
            >
              <div className="truncate font-semibold">
                {n.title || "Untitled"}
              </div>
              <div className="truncate text-caption text-muted">
                {n.plain_text || "Empty note"}
              </div>
            </li>
          ))}
          {canCreate && (
            <li
              className="cursor-pointer px-4 py-2"
              style={{
                background: idx === items.length ? "var(--side)" : "transparent",
                color: "var(--accent-text)",
              }}
              onMouseEnter={() => setIdx(items.length)}
              onClick={() => choose(items.length)}
            >
              Create note “{q.trim()}”
            </li>
          )}
          {total === 0 && (
            <li className="px-4 py-3 text-muted">No notes yet.</li>
          )}
        </ul>
      </div>
    </div>
  );
}
