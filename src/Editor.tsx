import { useRef, useState } from "react";
import type { ClipboardEvent, DragEvent, MouseEvent } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { openUrl } from "@tauri-apps/plugin-opener";
import { saveImage } from "./assets";
import { LinkCard, normalizeUrl } from "./LinkCard";
import type { Note } from "./notes";

const AssetImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), assetId: { default: null } };
  },
});

type Props = {
  note: Note;
  onChange: (json: string, text: string) => void;
};

const imageFiles = (list: FileList | null | undefined) =>
  Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));

export default function Editor({ note, onChange }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [linkInput, setLinkInput] = useState("");

  const editor = useEditor({
    extensions: [StarterKit, AssetImage, LinkCard],
    content: note.content ? JSON.parse(note.content) : "",
    onUpdate: ({ editor }) => {
      onChange(JSON.stringify(editor.getJSON()), editor.getText());
    },
  });

  const insertFiles = async (files: File[]) => {
    for (const file of files) {
      try {
        const img = await saveImage(note.id, file);
        editor
          ?.chain()
          .focus()
          .insertContent({
            type: "image",
            attrs: { src: img.src, assetId: img.id },
          })
          .run();
      } catch (err) {
        console.error(err);
        window.alert("Could not add image: " + String(err));
      }
    }
  };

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

  const onDrop = (e: DragEvent) => {
    const files = imageFiles(e.dataTransfer?.files);
    if (!files.length) return;
    e.preventDefault();
    e.stopPropagation();
    void insertFiles(files);
  };

  const onClick = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute("href") ?? "";
    if ((e.metaKey || e.ctrlKey) && /^https?:\/\//i.test(href)) {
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
      onDropCapture={onDrop}
      onClickCapture={onClick}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button
          className="rounded border px-2 py-0.5 text-xs"
          style={{ borderColor: "var(--tea)" }}
          onClick={() => fileInput.current?.click()}
        >
          Add image
        </button>
        <input
          className="w-56 rounded border bg-surface px-2 py-0.5 text-xs outline-none"
          style={{ borderColor: "var(--tea)" }}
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
        <span className="text-xs opacity-60">⌘-click a card to open it</span>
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
    </div>
  );
}
