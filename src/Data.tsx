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

  const card = "rounded-lg border border-border bg-surface p-4";
  const btn = "mt-3 h-9 rounded-sm px-3.5 text-body disabled:opacity-45";
  const btnPrimary = `${btn} bg-accent-strong text-white hover:brightness-90`;
  const btnNeutral = `${btn} border border-border hover:bg-side`;

  return (
    <div className="max-w-xl">
      <h1 className="text-title font-bold">Data</h1>
      <p className="mt-2 text-muted">
        Everything is stored on this Mac in: {dataDir || "…"}
      </p>

      <div className="mt-5 flex flex-col gap-4">
        <div className={card}>
          <div className="font-semibold">Backup (zip)</div>
          <p className="mt-1 text-body text-muted">
            One file with the database and all images. Best for safekeeping.
          </p>
          <button
            className={btnPrimary}
            disabled={busy}
            onClick={doBackup}
          >
            Create backup…
          </button>
        </div>

        <div className={card}>
          <div className="font-semibold">Export as Markdown</div>
          <p className="mt-1 text-body text-muted">
            One .md file per note, plus an images folder. Links become [[links]].
          </p>
          <button
            className={btnNeutral}
            disabled={busy}
            onClick={doMarkdown}
          >
            Export Markdown…
          </button>
        </div>

        <div className={card}>
          <div className="font-semibold">Export as JSON</div>
          <p className="mt-1 text-body text-muted">
            All tables in one readable file, including trashed notes.
          </p>
          <button
            className={btnNeutral}
            disabled={busy}
            onClick={doJson}
          >
            Export JSON…
          </button>
        </div>
      </div>

      {busy && <p className="mt-4 text-muted">Working…</p>}
      {msg && (
        <p className={`mt-4 ${msg.ok ? "text-text" : "text-accent-text"}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
