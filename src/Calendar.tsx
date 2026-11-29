import { useEffect, useMemo, useState } from "react";
import { listDated, type Note } from "./notes";
import { pad, prettyDate, todayIso } from "./dates";

type Props = {
  refreshKey: number;
  onOpen: (id: string) => void;
  onCreate: (date: string) => void;
};

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function Calendar({ refreshKey, onOpen, onCreate }: Props) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [picked, setPicked] = useState(todayIso());
  const [dated, setDated] = useState<Note[]>([]);

  useEffect(() => {
    listDated().then(setDated);
  }, [refreshKey]);

  const byDate = useMemo(() => {
    const m = new Map<string, Note[]>();
    for (const n of dated) {
      if (!n.date_start) continue;
      const list = m.get(n.date_start) ?? [];
      list.push(n);
      m.set(n.date_start, list);
    }
    return m;
  }, [dated]);

  const shift = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };

  const goToday = () => {
    const t = new Date();
    setYear(t.getFullYear());
    setMonth(t.getMonth());
    setPicked(todayIso());
  };

  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array<null>(offset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const today = todayIso();
  const monthLabel = new Date(year, month, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
  const dayNotes = byDate.get(picked) ?? [];

  return (
    <div className="max-w-4xl">
      <div className="mb-4 flex items-center gap-2">
        <h1 className="mr-3 text-title font-bold">{monthLabel}</h1>
        <button
          className="h-9 rounded-sm border border-border px-3.5 text-body hover:bg-side"
          onClick={() => shift(-1)}
          aria-label="Previous month"
        >
          ‹
        </button>
        <button
          className="h-9 rounded-sm border border-border px-3.5 text-body hover:bg-side"
          onClick={() => shift(1)}
          aria-label="Next month"
        >
          ›
        </button>
        <button
          className="h-9 rounded-sm border border-border px-3.5 text-body hover:bg-side"
          onClick={goToday}
        >
          Today
        </button>
      </div>

      <div className="grid grid-cols-7 gap-2">
        {WEEK.map((w) => (
          <div key={w} className="px-1 text-caption uppercase tracking-[0.08em] text-muted">
            {w}
          </div>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <div key={`e${i}`} />;
          const iso = `${year}-${pad(month + 1)}-${pad(day)}`;
          const count = byDate.get(iso)?.length ?? 0;
          const isToday = iso === today;
          const isPicked = iso === picked;
          return (
            <button
              key={iso}
              onClick={() => setPicked(iso)}
              className="h-20 rounded-sm p-1.5 text-left text-[15px]"
              style={{
                border: isToday
                  ? "2px solid var(--accent)"
                  : "1px solid var(--border)",
                background: isPicked ? "var(--side)" : "var(--surface)",
              }}
            >
              <div>{day}</div>
              <div className="mt-1 flex flex-wrap gap-0.5">
                {Array.from({ length: Math.min(count, 4) }).map((_, k) => (
                  <span
                    key={k}
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: "var(--dot)",
                      display: "inline-block",
                    }}
                  />
                ))}
                {count > 4 && <span className="text-caption text-muted">+{count - 4}</span>}
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-6">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold">{prettyDate(picked)}</h2>
          <button
            className="h-9 rounded-sm bg-accent-strong px-3.5 text-body text-white hover:brightness-90"
            onClick={() => onCreate(picked)}
          >
            New note on this day
          </button>
        </div>
        <ul className="mt-3">
          {dayNotes.length === 0 && (
            <li className="text-muted">No notes on this day.</li>
          )}
          {dayNotes.map((n) => (
            <li key={n.id}>
              <button
                className="w-full rounded-sm px-2 py-1.5 text-left hover:bg-side"
                onClick={() => onOpen(n.id)}
              >
                <span className="font-medium">{n.title || "Untitled"}</span>
                <span className="ml-2 text-caption text-muted">
                  {n.plain_text.slice(0, 60)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
