import { useEffect } from "react";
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
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { listNotes } from "./notes";
import { firstThumbs } from "./assets";
import {
  createEdge,
  deleteEdge,
  listEdges,
  loadPositions,
  savePosition,
} from "./graph";

type Props = { onOpen: (id: string) => void; refreshKey: number };

const cardStyle = {
  background: "#ffffff",
  border: "1px solid var(--tea)",
  borderRadius: 8,
  width: 180,
  color: "var(--ink)",
  fontSize: 14,
};

export default function Canvas({ onOpen, refreshKey }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const toFlowEdges = (rows: { id: string; node_a: string; node_b: string }[], ids: Set<string>): Edge[] =>
    rows
      .filter((e) => ids.has(e.node_a) && ids.has(e.node_b))
      .map((e) => ({
        id: e.id,
        source: e.node_a,
        target: e.node_b,
        style: { stroke: "var(--jade)", strokeWidth: 2 },
      }));

  useEffect(() => {
    (async () => {
      const [notes, pos, rows, thumbs] = await Promise.all([
        listNotes(),
        loadPositions(),
        listEdges(),
        firstThumbs(),
      ]);
      const ids = new Set(notes.map((n) => n.id));
      setNodes(
        notes.map((n, i) => ({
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
    })();
  }, [refreshKey]);

  const onConnect = async (c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    await createEdge(c.source, c.target);
    const rows = await listEdges();
    setEdges(toFlowEdges(rows, new Set(nodes.map((n) => n.id))));
  };

  return (
    <div style={{ width: "100%", height: "100vh", background: "var(--moon)" }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStop={(_, node) =>
          savePosition(node.id, node.position.x, node.position.y)
        }
        onNodeDoubleClick={(_, node) => onOpen(node.id)}
        onEdgesDelete={(deleted) => deleted.forEach((e) => deleteEdge(e.id))}
        connectionMode={ConnectionMode.Loose}
        fitView
      >
        <Background color="#50616D" gap={24} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
