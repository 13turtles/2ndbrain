import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { firstThumbs } from "./assets";
import {
  addToCanvas,
  canvasNoteIds,
  createCanvas,
  createEdge,
  deleteCanvas,
  deleteEdge,
  listCanvases,
  listEdges,
  loadPositions,
  removeFromCanvas,
  renameCanvas,
  savePosition,
  type CanvasInfo,
  type LinkRow,
} from "./graph";
import { listNotes, type Note } from "./notes";
import { tagsByNote } from "./tags";

type Props = {
  onOpen: (id: string) => void;
  refreshKey: number;
  dark?: boolean; // unused: theme comes from CSS variables
};

const KEY = "2ndbrain.canvas";
const readSaved = (): string => {
  try {
    return localStorage.getItem(KEY) || "home";
  } catch {
    return "home";
  }
};
const writeSaved = (id: string) => {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* ignore */
  }
};

const cardStyle = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  width: 180,
  color: "var(--text)",
  fontSize: 13,
};

const toFlowEdges = (rows: LinkRow[], ids: Set<string>): Edge[] =>
  rows
    .filter((e) => ids.has(e.node_a) && ids.has(e.node_b))
    .map((e) => ({
      id: e.id,
      source: e.node_a,
      target: e.node_b,
      style: { stroke: "var(--link)", strokeWidth: 2 },
    }));

const btnClass = "h-8 rounded-sm border border-border px-2.5 text-body hover:bg-card";
const selClass =
  "h-8 rounded-sm border border-border bg-surface px-2 text-body outline-none focus:border-accent";

export default function Canvas({ onOpen, refreshKey }: Props) {
  const [canvases, setCanvases] = useState<CanvasInfo[]>([]);
  const [canvasId, setCanvasId] = useState<string>(readSaved);
  const [allNotes, setAllNotes] = useState<Note[]>([]);
  const [onCanvas, setOnCanvas] = useState<Set<string>>(new Set());
  const [tick, setTick] = useState(0);
  const [naming, setNaming] = useState<"new" | "rename" | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const rfRef = useRef<ReactFlowInstance | null>(null);

  const isHome = canvasId === "home";
  const current = canvases.find((c) => c.id === canvasId);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [list, notes, rows, thumbs, noteTags] = await Promise.all([
        listCanvases(),
        listNotes(),
        listEdges(),
        firstThumbs(),
        tagsByNote(),
      ]);
      if (cancelled) return;
      setCanvases(list);
      if (!list.some((c) => c.id === canvasId)) {
        setCanvasId("home");
        writeSaved("home");
        return;
      }
      const pos = await loadPositions(canvasId);
      const members =
        canvasId === "home"
          ? new Set(notes.map((n) => n.id))
          : new Set(await canvasNoteIds(canvasId));
      if (cancelled) return;
      const shown = notes.filter((n) => members.has(n.id));
      const ids = new Set(shown.map((n) => n.id));
      setAllNotes(notes);
      setOnCanvas(ids);
      setNodes(
        shown.map((n, i) => ({
          id: n.id,
          position: pos[n.id] ?? {
            x: (i % 4) * 230,
            y: Math.floor(i / 4) * 130,
          },
          deletable: false,
          data: {
            label: (
              <div>
                {thumbs[n.id] && (
                  <img
                    src={thumbs[n.id]}
                    alt=""
                    draggable={false}
                    style={{
                      width: "100%",
                      height: 80,
                      objectFit: "cover",
                      borderRadius: 4,
                      marginBottom: 4,
                    }}
                  />
                )}
                {n.title || "Untitled"}
                {(noteTags[n.id]?.length ?? 0) > 0 && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 4,
                      marginTop: 6,
                    }}
                  >
                    {noteTags[n.id].slice(0, 3).map((t) => (
                      <span
                        key={t.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          fontSize: 11,
                          lineHeight: "16px",
                          padding: "0 6px",
                          borderRadius: 99,
                          background: "var(--side)",
                          color: "var(--text)",
                        }}
                      >
                        <i
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: "50%",
                            background: t.color ?? "var(--muted)",
                            display: "inline-block",
                          }}
                        />
                        {t.name}
                      </span>
                    ))}
                    {noteTags[n.id].length > 3 && (
                      <span style={{ fontSize: 11, color: "var(--muted)" }}>
                        +{noteTags[n.id].length - 3}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ),
          },
          style: cardStyle,
        }))
      );
      setEdges(toFlowEdges(rows, ids));
      window.setTimeout(
        () => rfRef.current?.fitView({ padding: 0.2, duration: 200 }),
        80
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshKey, canvasId, tick]);

  const pick = (id: string) => {
    setCanvasId(id);
    writeSaved(id);
    setNaming(null);
    setConfirmDel(false);
  };

  const startNaming = (kind: "new" | "rename") => {
    setNaming(kind);
    setNameInput(kind === "rename" ? current?.name ?? "" : "");
  };

  const submitName = async () => {
    const name = nameInput.trim();
    if (!name) return;
    if (naming === "new") {
      const id = await createCanvas(name);
      pick(id);
    } else if (naming === "rename") {
      await renameCanvas(canvasId, name);
    }
    setNaming(null);
    setNameInput("");
    setTick((t) => t + 1);
  };

  const removeCanvas = async () => {
    if (isHome) return;
    if (!confirmDel) {
      setConfirmDel(true);
      return;
    }
    await deleteCanvas(canvasId);
    pick("home");
    setTick((t) => t + 1);
  };

  const addNote = async (id: string) => {
    if (!id) return;
    const maxY = nodes.reduce((m, n) => Math.max(m, n.position.y), -130);
    await addToCanvas(canvasId, id, 0, maxY + 130);
    setTick((t) => t + 1);
  };

  const removeSelected = async () => {
    for (const n of nodes.filter((x) => x.selected)) {
      await removeFromCanvas(canvasId, n.id);
    }
    setTick((t) => t + 1);
  };

  const onConnect = async (c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    await createEdge(c.source, c.target);
    const rows = await listEdges();
    setEdges(toFlowEdges(rows, new Set(nodes.map((n) => n.id))));
  };

  return (
    <div
      style={{
        width: "100%",
        height: "100vh",
        background: "var(--bg)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        className="flex flex-wrap items-center gap-2 border-b border-border bg-side px-4 py-2.5"
      >
        <select
          className={selClass}
          value={canvasId}
          onChange={(e) => pick(e.target.value)}
        >
          {canvases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        {naming ? (
          <>
            <input
              autoFocus
              className={selClass}
              placeholder="Canvas name"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitName();
                if (e.key === "Escape") setNaming(null);
              }}
            />
            <button className={btnClass} onClick={submitName}>
              Save
            </button>
            <button
              className={btnClass}
              onClick={() => setNaming(null)}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button
              className={btnClass}
              onClick={() => startNaming("new")}
            >
              New canvas
            </button>
            {!isHome && (
              <button
                className={btnClass}
                onClick={() => startNaming("rename")}
              >
                Rename
              </button>
            )}
            {!isHome && (
              <button
                className={`${btnClass} border-accent-text! text-accent-text`}
                title="Notes are kept; only this canvas layout is deleted"
                onClick={removeCanvas}
              >
                {confirmDel ? "Click again to confirm" : "Delete canvas"}
              </button>
            )}
          </>
        )}

        {!isHome && !naming && (
          <>
            <select
              className={selClass}
              value=""
              onChange={(e) => void addNote(e.target.value)}
            >
              <option value="">Add note…</option>
              {allNotes
                .filter((n) => !onCanvas.has(n.id))
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title || "Untitled"}
                  </option>
                ))}
            </select>
            <button
              className={btnClass}
              onClick={removeSelected}
              title="Select cards first. The notes themselves are kept."
            >
              Remove selected
            </button>
          </>
        )}
      </div>

      <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
        <div style={{ position: "absolute", inset: 0 }}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onInit={(inst) => {
              rfRef.current = inst;
            }}
            onNodeDragStop={(_, node) =>
              savePosition(canvasId, node.id, node.position.x, node.position.y)
            }
            onNodeDoubleClick={(_, node) => onOpen(node.id)}
            onEdgesDelete={(deleted) => deleted.forEach((e) => deleteEdge(e.id))}
            connectionMode={ConnectionMode.Loose}
            style={{ "--xy-background-color": "var(--bg)" } as CSSProperties}
            fitView
          >
            <Background gap={24} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        {nodes.length === 0 && (
          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-body text-muted"
          >
            {isHome
              ? "No notes yet. Create one with New note."
              : "This canvas is empty. Use “Add note…” above."}
          </div>
        )}
      </div>
    </div>
  );
}
