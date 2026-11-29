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

type Props = {
  onOpen: (id: string) => void;
  refreshKey: number;
  dark: boolean;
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
  border: "1px solid var(--tea)",
  borderRadius: 8,
  width: 180,
  color: "var(--ink)",
  fontSize: 14,
};

const toFlowEdges = (rows: LinkRow[], ids: Set<string>): Edge[] =>
  rows
    .filter((e) => ids.has(e.node_a) && ids.has(e.node_b))
    .map((e) => ({
      id: e.id,
      source: e.node_a,
      target: e.node_b,
      style: { stroke: "var(--jade)", strokeWidth: 2 },
    }));

const btnStyle = { borderColor: "var(--tea)" };
const btnClass = "rounded border px-2 py-0.5 text-sm";
const selClass = "rounded border bg-surface px-2 py-0.5 text-sm outline-none";

export default function Canvas({ onOpen, refreshKey, dark }: Props) {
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
      const [list, notes, rows, thumbs] = await Promise.all([
        listCanvases(),
        listNotes(),
        listEdges(),
        firstThumbs(),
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
        background: "var(--moon)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        className="flex flex-wrap items-center gap-2 border-b px-3 py-2"
        style={{ borderColor: "var(--tea)", background: "var(--surface-soft)" }}
      >
        <select
          className={selClass}
          style={btnStyle}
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
              style={btnStyle}
              placeholder="Canvas name"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitName();
                if (e.key === "Escape") setNaming(null);
              }}
            />
            <button className={btnClass} style={btnStyle} onClick={submitName}>
              Save
            </button>
            <button
              className={btnClass}
              style={btnStyle}
              onClick={() => setNaming(null)}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button
              className={btnClass}
              style={btnStyle}
              onClick={() => startNaming("new")}
            >
              New canvas
            </button>
            {!isHome && (
              <button
                className={btnClass}
                style={btnStyle}
                onClick={() => startNaming("rename")}
              >
                Rename
              </button>
            )}
            {!isHome && (
              <button
                className={btnClass}
                style={{
                  borderColor: "var(--vermilion)",
                  color: "var(--vermilion)",
                }}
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
              style={btnStyle}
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
              style={btnStyle}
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
            colorMode={dark ? "dark" : "light"}
            style={{ "--xy-background-color": "var(--moon)" } as CSSProperties}
            fitView
          >
            <Background color="#50616D" gap={24} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        {nodes.length === 0 && (
          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm opacity-60"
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
