import { useEffect, useState } from "react";
import { appDataDir } from "@tauri-apps/api/path";
import { open, save } from "@tauri-apps/plugin-dialog";
import { backupTo, exportJsonTo, exportMarkdownTo } from "./exporter";
import { todayIso } from "./dates";

export default function Data() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dataDir, setDataDir] = useState("");

  useEffect(() => {
    appDataDir().then(setDataDir);
  }, []);

  const run = async (job: () => Promise<string | null>) => {
    setBusy(true);
    setMsg(null);
    try {
      const text = await job();
      if (text) setMsg({ ok: true, text });
    } catch (err) {
      console.error(err);
      setMsg({ ok: false, text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const doMarkdown = () =>
    run(async () => {
      const dir = await open({
        directory: true,
        recursive: true,
        title: "Choose where to put the export",
      });
      if (!dir) return null;
      const r = await exportMarkdownTo(dir);
      return `Exported ${r.notes} notes and ${r.images} images to ${r.folder}`;
    });

  const doJson = () =>
    run(async () => {
      const path = await save({
        defaultPath: `2ndbrain-export-${todayIso()}.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return null;
      await exportJsonTo(path);
      return `Saved ${path}`;
    });

  const doBackup = () =>
    run(async () => {
      const path = await save({
        defaultPath: `2ndbrain-backup-${todayIso()}.zip`,
        filters: [{ name: "Zip", extensions: ["zip"] }],
      });
      if (!path) return null;
      await backupTo(path);
      return `Backup saved to ${path}`;
    });

  const card = "rounded border bg-white p-4";
  const btn = "mt-3 rounded px-3 py-1 text-sm text-white disabled:opacity-50";

  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-medium">Data</h1>
      <p className="mt-2 text-sm opacity-70">
        Everything is stored on this Mac in: {dataDir || "…"}
      </p>

      <div className="mt-5 flex flex-col gap-4">
        <div className={card} style={{ borderColor: "var(--tea)" }}>
          <div className="font-medium">Backup (zip)</div>
          <p className="text-sm opacity-70">
            One file with the database and all images. Best for safekeeping.
          </p>
          <button
            className={btn}
            style={{ background: "var(--vermilion)" }}
            disabled={busy}
            onClick={doBackup}
          >
            Create backup…
          </button>
        </div>

        <div className={card} style={{ borderColor: "var(--tea)" }}>
          <div className="font-medium">Export as Markdown</div>
          <p className="text-sm opacity-70">
            One .md file per note, plus an images folder. Links become [[links]].
          </p>
          <button
            className={btn}
            style={{ background: "var(--jade)" }}
            disabled={busy}
            onClick={doMarkdown}
          >
            Export Markdown…
          </button>
        </div>

        <div className={card} style={{ borderColor: "var(--tea)" }}>
          <div className="font-medium">Export as JSON</div>
          <p className="text-sm opacity-70">
            All tables in one readable file, including trashed notes.
          </p>
          <button
            className={btn}
            style={{ background: "var(--ink)" }}
            disabled={busy}
            onClick={doJson}
          >
            Export JSON…
          </button>
        </div>
      </div>

      {busy && <p className="mt-4 text-sm">Working…</p>}
      {msg && (
        <p
          className="mt-4 text-sm"
          style={{ color: msg.ok ? "var(--ink)" : "var(--vermilion)" }}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
