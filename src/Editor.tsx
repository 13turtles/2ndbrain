import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { Note } from "./notes";

type Props = {
  note: Note;
  onChange: (json: string, text: string) => void;
};

export default function Editor({ note, onChange }: Props) {
  const editor = useEditor({
    extensions: [StarterKit],
    content: note.content ? JSON.parse(note.content) : "",
    onUpdate: ({ editor }) => {
      onChange(JSON.stringify(editor.getJSON()), editor.getText());
    },
  });

  return <EditorContent editor={editor} />;
}