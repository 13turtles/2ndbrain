import { useEffect, useState } from "react";
import { appDataDir } from "@tauri-apps/api/path";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { backupTo, exportJsonTo, exportMarkdownTo } from "./exporter";
import { autoBackupInfo, restoreFrom, type BackupInfo } from "./backups";
import { todayIso } from "./dates";

export default function Data() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dataDir, setDataDir] = useState("");
  const [progress, setProgress] = useState("");
  const [auto, setAuto] = useState<BackupInfo | null>(null);

  useEffect(() => {
    appDataDir().then(setDataDir);
    autoBackupInfo().then(setAuto).catch(console.error);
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

  const doRestore = () =>
    run(async () => {
      const picked = await open({
        multiple: false,
        directory: false,
        defaultPath: auto?.dir,
        title: "Choose a 2ndBrain backup (.zip)",
        filters: [{ name: "Zip", extensions: ["zip"] }],
      });
      if (!picked || Array.isArray(picked)) return null;
      const ok = await ask(
        "Restoring replaces ALL notes, links, tags and images currently in the app with the contents of this backup.\n\nA safety backup of the current state is saved first.",
        { title: "Restore backup?", kind: "warning", okLabel: "Restore", cancelLabel: "Cancel" }
      );
      if (!ok) return null;
      const r = await restoreFrom(picked, setProgress);
      setTimeout(() => window.location.reload(), 2500);
      return `Restored ${r.notes} notes and ${r.images} image files. Safety backup of the previous state: ${r.safety}. Reloading…`;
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

      <p className="mt-1 text-body text-muted">
        Automatic backup: once a day when you open the app, the last 7 are kept
        {auto
          ? ` (${auto.count} stored, latest ${auto.last ?? "none yet"}) in ${auto.dir}`
          : ""}
        .
      </p>

      {(busy || msg) && (
        <div
          role="status"
          className={`mt-4 rounded-lg border px-4 py-3 ${
            busy || msg?.ok
              ? "border-border bg-surface"
              : "border-accent-text bg-surface text-accent-text"
          }`}
        >
          {busy
            ? `Working…${progress ? ` (${progress})` : ""}`
            : msg?.text}
        </div>
      )}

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
          <div className="font-semibold">Restore from backup</div>
          <p className="mt-1 text-body text-muted">
            Replaces everything in the app with the contents of a backup zip.
            A safety backup of the current state is saved first.
          </p>
          <button className={btnNeutral} disabled={busy} onClick={doRestore}>
            Restore…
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

    </div>
  );
}
