import type { CanvasEdge, CanvasNode } from "./flowCanvasModel";
import type { Box } from "./flowRouting";

// Layout only. Triggers are alternatives, so their outputs join alongside the
// stack instead of drawing an arrow from one event into the next.
export function phoneNodes(
  nodes: CanvasNode[],
  heights: Record<string, number>,
  width: number,
) {
  const cardWidth = Math.min(360, Math.max(180, width - 68));
  const x = (width - cardWidth) / 2;
  let y = 22;
  return nodes.map((node, index) => {
    const height = heights[node.id] || 100;
    const result = { ...node, x, y, width: cardWidth, height };
    y += height + (nodes[index + 1]?.kind === "triggers" ? 30 : 50);
    return result;
  });
}

export function phoneOutlet(box: Box, shared: boolean) {
  return shared
    ? { x: box.x + box.width, y: box.y + box.height / 2 }
    : { x: box.x + box.width / 2, y: box.y + box.height };
}

export function phoneRoutes(
  boxes: (Box & Pick<CanvasNode, "kind">)[],
  edges: CanvasEdge[],
  multipleStarts: boolean,
) {
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const lastStart = boxes.filter((box) => box.kind === "triggers").at(-1);
  return edges.map((edge) => {
    const source = byId.get(edge.from)!;
    const target = byId.get(edge.to)!;
    const shared = multipleStarts && source.kind === "triggers";
    const start = phoneOutlet(source, shared);
    const end = { x: target.x + target.width / 2, y: target.y };
    const rail = start.x + 21;
    const join = end.y - 25;
    const path = shared
      ? `M ${start.x} ${start.y} H ${rail - 11} q 11 0 11 11 V ${join - 11} q 0 11 -11 11 H ${end.x + 11} q -11 0 -11 11 V ${end.y}`
      : `M ${start.x} ${start.y} V ${end.y}`;
    return {
      path,
      points: [start, end],
      midpoint: { x: end.x - 18, y: join },
      label: !shared || source === lastStart,
    };
  });
}
