import { describe, expect, it } from "vitest";
import { canvasModel } from "./flowCanvasModel";
import { phoneNodes, phoneRoutes } from "./flowPhoneLayout";

describe("phone canvas", () => {
  it.each([290, 320, 390, 680])(
    "keeps cards and alternate starts inside %i pixels",
    (width) => {
      const { nodes, edges } = canvasModel(
        { triggers: [{}, {}, {}], conditions: [{}], actions: [{}, {}] },
        "nb",
      );
      const layout = phoneNodes(
        nodes,
        { [nodes[1].id]: 191, [nodes[3].id]: 263 },
        width,
      );
      layout.forEach((box, i) => {
        expect(box.x).toBeGreaterThanOrEqual(24);
        expect(box.x + box.width + 24).toBeLessThanOrEqual(width);
        if (i)
          expect(box.y).toBeGreaterThan(layout[i - 1].y + layout[i - 1].height);
      });
      const routes = phoneRoutes(layout, edges, true);
      const starts = routes.filter((r) => r.points[0].x > width / 2);
      expect(starts).toHaveLength(3);
      expect(starts.filter((r) => r.label)).toHaveLength(1);
      for (const start of starts)
        expect(start.points[1]).toEqual({ x: width / 2, y: layout[3].y });
      expect(routes.at(0)?.points[0]).toEqual({
        x: width / 2,
        y: layout[3].y + 263,
      });
    },
  );
  it("does not invent a connection after a stop", () => {
    const { nodes, edges } = canvasModel(
      { triggers: [{}], actions: [{ stop: "end" }, {}] },
      "nb",
    );
    const routes = phoneRoutes(phoneNodes(nodes, {}, 390), edges, false);
    expect(routes).toHaveLength(1);
    expect(routes[0].points[0].x).toBe(195);
  });
});
