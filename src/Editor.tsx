import { useRef } from "react";
import type { ClipboardEvent, DragEvent } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { saveImage } from "./assets";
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

  const editor = useEditor({
    extensions: [StarterKit, AssetImage],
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

  const onPaste = (e: ClipboardEvent) => {
    const files = imageFiles(e.clipboardData?.files);
    if (!files.length) return;
    e.preventDefault();
    e.stopPropagation();
    void insertFiles(files);
  };

  const onDrop = (e: DragEvent) => {
    const files = imageFiles(e.dataTransfer?.files);
    if (!files.length) return;
    e.preventDefault();
    e.stopPropagation();
    void insertFiles(files);
  };

  return (
    <div onPasteCapture={onPaste} onDropCapture={onDrop}>
      <div className="mb-2">
        <button
          className="rounded border px-2 py-0.5 text-xs"
          style={{ borderColor: "var(--tea)" }}
          onClick={() => fileInput.current?.click()}
        >
          Add image
        </button>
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
