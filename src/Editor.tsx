import { useEffect, useRef, useState } from "react";
import type { ClipboardEvent, DragEvent, MouseEvent } from "react";
import { useEditor, EditorContent, type Editor as TipTapEditor } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { openUrl } from "@tauri-apps/plugin-opener";
import { saveImage } from "./assets";
import { LinkCard, normalizeUrl } from "./LinkCard";
import { listNotes, type Note } from "./notes";

const AssetImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), assetId: { default: null } };
  },
});

type Props = {
  note: Note;
  onChange: (json: string, text: string) => void;
};

type AcItem = { title: string; isNew: boolean };
type Ac = {
  from: number;
  to: number;
  query: string;
  left: number;
  top: number;
  items: AcItem[];
  idx: number;
};
type Fmt = { left: number; top: number };

const imageFiles = (list: FileList | null | undefined) =>
  Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));

const hasFiles = (e: DragEvent) =>
  Array.from(e.dataTransfer?.types ?? []).includes("Files");

const FORMATS: {
  label: string;
  title: string;
  active: (e: TipTapEditor) => boolean;
  run: (e: TipTapEditor) => void;
  cls?: string;
}[] = [
  { label: "B", title: "Bold", cls: "font-bold", active: (e) => e.isActive("bold"), run: (e) => e.chain().focus().toggleBold().run() },
  { label: "I", title: "Italic", cls: "italic", active: (e) => e.isActive("italic"), run: (e) => e.chain().focus().toggleItalic().run() },
  { label: "S", title: "Strikethrough", cls: "line-through", active: (e) => e.isActive("strike"), run: (e) => e.chain().focus().toggleStrike().run() },
  { label: "</>", title: "Code", cls: "font-mono text-caption", active: (e) => e.isActive("code"), run: (e) => e.chain().focus().toggleCode().run() },
  { label: "H2", title: "Heading", cls: "font-semibold", active: (e) => e.isActive("heading", { level: 2 }), run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { label: "•", title: "Bullet list", active: (e) => e.isActive("bulletList"), run: (e) => e.chain().focus().toggleBulletList().run() },
  { label: "❝", title: "Quote", active: (e) => e.isActive("blockquote"), run: (e) => e.chain().focus().toggleBlockquote().run() },
];

export default function Editor({ note, onChange }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [linkInput, setLinkInput] = useState("");
  const [ac, setAc] = useState<Ac | null>(null);
  const [fmt, setFmt] = useState<Fmt | null>(null);

  const acRef = useRef<Ac | null>(null);
  acRef.current = ac;
  const edRef = useRef<TipTapEditor | null>(null);
  const notesRef = useRef<Note[]>([]);
  const dismissed = useRef<number | null>(null);

  const loadNotes = () => {
    void listNotes().then((l) => {
      notesRef.current = l;
    });
  };

  useEffect(loadNotes, []);

  const refreshUi = (ed: TipTapEditor) => {
    const { selection } = ed.state;
    const view = ed.view;

    // [[ autocomplete
    let next: Ac | null = null;
    if (selection.empty && ed.isFocused) {
      const $from = selection.$from;
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
      const m = /\[\[([^\[\]\n]*)$/.exec(before);
      if (m) {
        const from = selection.from - m[0].length;
        if (dismissed.current !== from) {
          const query = m[1];
          const q = query.trim().toLowerCase();
          const items: AcItem[] = notesRef.current
            .filter((n) => n.id !== note.id && n.title && n.title.toLowerCase().includes(q))
            .slice(0, 6)
            .map((n) => ({ title: n.title, isNew: false }));
          const exact = notesRef.current.some((n) => n.title.toLowerCase() === q);
          if (q && !exact) items.push({ title: query.trim(), isNew: true });
          if (items.length) {
            const c = view.coordsAtPos(selection.from);
            const prev = acRef.current;
            next = {
              from,
              to: selection.from,
              query,
              left: Math.min(c.left, window.innerWidth - 300),
              top: c.bottom + 4,
              items,
              idx: prev && prev.from === from ? Math.min(prev.idx, items.length - 1) : 0,
            };
            if (!prev) loadNotes();
          }
        }
      } else {
        dismissed.current = null;
      }
    }
    setAc(next);

    // floating format bar
    if (!selection.empty && selection instanceof TextSelection && ed.isFocused) {
      const a = view.coordsAtPos(selection.from);
      const b = view.coordsAtPos(selection.to);
      let top = a.top - 44;
      if (top < 8) top = b.bottom + 8;
      setFmt({ left: Math.max(8, Math.min(a.left, window.innerWidth - 320)), top });
    } else {
      setFmt(null);
    }
  };

  const insertFiles = async (files: File[], at?: number) => {
    let pos = at;
    for (const file of files) {
      try {
        const img = await saveImage(note.id, file);
        const node = { type: "image", attrs: { src: img.src, assetId: img.id } };
        if (pos !== undefined) {
          edRef.current?.chain().focus().insertContentAt(pos, node).run();
          pos += 1;
        } else {
          edRef.current?.chain().focus().insertContent(node).run();
        }
      } catch (err) {
        console.error(err);
        window.alert("Could not add image: " + String(err));
      }
    }
  };

  const choose = (i: number) => {
    const cur = acRef.current;
    const ed = edRef.current;
    if (!cur || !ed) return;
    const item = cur.items[i];
    if (!item) return;
    ed.chain()
      .focus()
      .insertContentAt({ from: cur.from, to: cur.to }, { type: "text", text: `[[${item.title}]]` })
      .run();
    setAc(null);
  };
  const chooseRef = useRef(choose);
  chooseRef.current = choose;

  const editor = useEditor({
    extensions: [StarterKit, AssetImage, LinkCard],
    content: note.content ? JSON.parse(note.content) : "",
    onUpdate: ({ editor }) => {
      onChange(JSON.stringify(editor.getJSON()), editor.getText());
      refreshUi(editor);
    },
    onSelectionUpdate: ({ editor }) => refreshUi(editor),
    onBlur: () => {
      setAc(null);
      setFmt(null);
    },
    editorProps: {
      handleKeyDown: (_view, event) => {
        const cur = acRef.current;
        if (!cur || event.isComposing) return false;
        if (event.key === "ArrowDown") {
          setAc({ ...cur, idx: (cur.idx + 1) % cur.items.length });
          return true;
        }
        if (event.key === "ArrowUp") {
          setAc({ ...cur, idx: (cur.idx - 1 + cur.items.length) % cur.items.length });
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          chooseRef.current(cur.idx);
          return true;
        }
        if (event.key === "Escape") {
          dismissed.current = cur.from;
          setAc(null);
          return true;
        }
        return false;
      },
    },
  });
  edRef.current = editor;

  useEffect(() => {
    const hide = () => {
      setAc(null);
      setFmt(null);
    };
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, []);

  const insertCard = (url: string) => {
    editor
      ?.chain()
      .focus()
      .insertContent({ type: "linkCard", attrs: { url, title: "" } })
      .run();
  };

  const onPaste = (e: ClipboardEvent) => {
    const files = imageFiles(e.clipboardData?.files);
    if (files.length) {
      e.preventDefault();
      e.stopPropagation();
      void insertFiles(files);
      return;
    }
    const text = e.clipboardData?.getData("text/plain") ?? "";
    const url = normalizeUrl(text, true);
    if (url) {
      e.preventDefault();
      e.stopPropagation();
      insertCard(url);
    }
  };

  const onDragOver = (e: DragEvent) => {
    if (hasFiles(e)) e.preventDefault();
  };

  const onDrop = (e: DragEvent) => {
    const files = imageFiles(e.dataTransfer?.files);
    if (!files.length) return;
    e.preventDefault();
    e.stopPropagation();
    const at = editor?.view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos;
    void insertFiles(files, at);
  };

  const onClick = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute("href") ?? "";
    if (!/^https?:\/\//i.test(href)) return;
    // Link cards open on a plain click; links inside text need ⌘/Ctrl-click.
    if (a.classList.contains("link-card") || e.metaKey || e.ctrlKey) {
      void openUrl(href);
    }
  };

  const addFromInput = () => {
    const url = normalizeUrl(linkInput);
    if (!url) {
      window.alert("That doesn't look like a web address.");
      return;
    }
    insertCard(url);
    setLinkInput("");
  };

  return (
    <div
      onPasteCapture={onPaste}
      onDragOverCapture={onDragOver}
      onDropCapture={onDrop}
      onClickCapture={onClick}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button
          className="h-7 rounded-sm border border-border px-2 text-caption"
          onClick={() => fileInput.current?.click()}
        >
          Add image
        </button>
        <input
          className="h-7 w-56 rounded-sm border border-border bg-surface px-2 text-caption outline-none focus:border-accent"
          placeholder="Add link: paste address, Enter"
          value={linkInput}
          onChange={(e) => setLinkInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addFromInput();
            }
          }}
        />
        <span className="text-caption text-muted">Click a card to open it</span>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          multiple
          hidden
          onChange={(e) => {
            void insertFiles(imageFiles(e.target.files));
            e.target.value = "";
          }}
        />
      </div>
      <EditorContent editor={editor} />

      {fmt && editor && (
        <div
          className="fixed z-40 flex gap-0.5 rounded-lg border border-border bg-surface p-1 shadow-lg"
          style={{ left: fmt.left, top: fmt.top }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {FORMATS.map((f) => (
            <button
              key={f.label}
              title={f.title}
              aria-label={f.title}
              className={`h-8 min-w-8 rounded-sm px-2 text-body hover:bg-side ${f.cls ?? ""} ${
                f.active(editor) ? "bg-side text-accent-text" : ""
              }`}
              onClick={() => {
                f.run(editor);
                refreshUi(editor);
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {ac && (
        <ul
          className="fixed z-40 w-72 overflow-hidden rounded-lg border border-border bg-surface py-1 shadow-lg"
          style={{ left: ac.left, top: ac.top }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {ac.items.map((it, i) => (
            <li
              key={`${it.isNew}-${it.title}`}
              className={`cursor-pointer truncate px-3 py-1.5 ${
                it.isNew ? "text-accent-text" : ""
              } ${i === ac.idx ? "bg-side" : ""}`}
              onMouseEnter={() => setAc({ ...ac, idx: i })}
              onClick={() => choose(i)}
            >
              {it.isNew ? `Link “${it.title}” (new note)` : it.title}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
