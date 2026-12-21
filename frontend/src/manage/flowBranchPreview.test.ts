import { describe, expect, it } from "vitest";
import type { Home } from "../types";
import { branchPreview } from "./flowBranchPreview";
import { flowNarrative } from "./flowNarrative";
import { simulationPath } from "./flowSimulation";

const home = { controls: [], areas: [] } as unknown as Home;
const root = ["actions", 2];
const triggers = [
  { trigger: "time", at: "06:00:00", alias: "Wake up", id: "morning" },
  { trigger: "sun", event: "sunset", id: "evening" },
];
const row = { condition: "trigger", id: ["evening", "morning"] };

describe("branch summaries", () => {
  it("shows the selected triggers by name in the editor and on the board", () => {
    const block = { if: [row], then: [{ delay: 30 }], else: [] };
    const lanes = branchPreview(block, root, triggers, home, "en");
    for (const text of [
      lanes[0].title,
      flowNarrative(row, "conditions", home, "en", undefined, triggers).detail,
    ]) {
      expect(text).toContain("Wake up");
      expect(text).toContain("The sun sets");
      expect(text).not.toContain("evening");
    }
    expect(lanes[1].paths).toEqual([simulationPath([...root, "then", 0])]);
    expect(lanes[2]).toMatchObject({
      label: "No",
      title: "Continue",
      paths: [],
    });
  });
  it("keeps native short and long condition paths aligned with the simulation trace", () => {
    const sub = [
      { condition: "time", after: "20:00:00" },
      { condition: "sun", after: "sunset" },
    ];
    for (const [group, key] of [
      [{ or: sub }, "or"],
      [{ condition: "or", conditions: sub }, "conditions"],
    ] as const) {
      const lanes = branchPreview(group, root, [], home, "nb");
      expect(lanes[0].title).toBe("Etter 20:00");
      expect(lanes[1].paths).toEqual([simulationPath([...root, key, 1])]);
      const choice = branchPreview(
        { if: [group], then: [] },
        root,
        [],
        home,
        "nb",
      )[0];
      expect(choice.title).toContain(" eller ");
      expect(choice.title).toContain("solnedgang");
    }
  });
  it("keeps the named choice, fallback and nested parallel actions distinct", () => {
    const block = {
      choose: [
        {
          alias: "Evening",
          conditions: [row],
          sequence: [{ delay: 1 }, { delay: 5 }],
        },
      ],
      default: [{ delay: 2 }],
    };
    const lanes = branchPreview(block, root, triggers, home, "en");
    expect(lanes[0].label).toContain("Evening");
    expect(lanes[0].paths[1]).toBe(
      simulationPath([...root, "choose", 0, "sequence", 1]),
    );
    expect(lanes[1].paths[0]).toBe(simulationPath([...root, "default", 0]));
    const parallel = branchPreview(
      {
        parallel: [{ delay: 1 }, { alias: "Night", sequence: [{ delay: 2 }] }],
      },
      root,
      [],
      home,
      "en",
    );
    expect(parallel[0].paths[0]).toBe(simulationPath([...root, "parallel", 0]));
    expect(parallel[1].label).toBe("Night");
    expect(parallel[1].paths[0]).toBe(
      simulationPath([...root, "parallel", 1, "sequence", 0]),
    );
  });
});
