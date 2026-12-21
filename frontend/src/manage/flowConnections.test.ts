import { describe, expect, it } from "vitest";
import { planConnection } from "./flowConnections";
import { canvasModel } from "./flowCanvasModel";
import { createSimulationScenario, simulateFlow } from "./flowSimulation";
import type { Home } from "../types";
const id = (kind: string, index: number) => JSON.stringify([kind, index]);
const fixture = () => ({
  triggers: [{ trigger: "time", at: "20:00:00" }],
  conditions: [],
  actions: [
    {
      action: "light.turn_on",
      target: { entity_id: "light.a" },
      data: { brightness: "{{ level }}" },
    },
    { delay: 60 },
    {
      action: "light.turn_off",
      enabled: false,
      target: { entity_id: "light.a" },
    },
  ],
  mode: "queued",
  variables: { level: 120 },
});
describe("real canvas connections", () => {
  it("reuses the current graph for target previews without changing any plan", () => {
    const config = fixture(),
      before = structuredClone(config);
    const graph = canvasModel(config, "nb");
    for (const source of graph.nodes)
      for (const target of graph.nodes)
        for (const mode of [
          "sequence",
          "parallel",
          "any",
          "all",
          "event",
          "then",
          "else",
        ] as const)
          expect(
            planConnection(config, source.id, target.id, mode, "nb", graph),
          ).toEqual(planConnection(config, source.id, target.id, mode, "nb"));
    expect(config).toEqual(before);
  });
  it("reconnects sequence in either direction without dropping settings or creating a loop", () => {
    for (const [from, to, order] of [
      [0, 2, [0, 2, 1]],
      [2, 0, [1, 2, 0]],
    ] as const) {
      const config = fixture(),
        before = structuredClone(config);
      const plan = planConnection(
        config,
        id("actions", from),
        id("actions", to),
        "sequence",
        "nb",
      );
      expect(plan.ok).toBe(true);
      if (!plan.ok) throw new Error(plan.message);
      expect(plan.patch.actions).toEqual(order.map((i) => config.actions[i]));
      const saved = { ...config, ...plan.patch };
      expect(saved.variables).toEqual(before.variables);
      expect(saved.mode).toBe("queued");
      expect(config).toEqual(before);
      expect(canvasModel(saved, "nb").edges).toHaveLength(3);
    }
  });
  it("can select a different first action from an event", () => {
    const c = fixture();
    const p = planConnection(
      c,
      id("triggers", 0),
      id("actions", 2),
      "sequence",
      "nb",
    );
    expect(p.ok && p.patch.actions).toEqual([
      c.actions[2],
      c.actions[0],
      c.actions[1],
    ]);
  });
  it("groups two cards into native parallel sequences, preserving data and other actions", () => {
    const c = fixture();
    c.actions[0].data = { brightness: 120 } as any;
    const before = structuredClone(c);
    const p = planConnection(
      c,
      id("actions", 0),
      id("actions", 2),
      "parallel",
      "nb",
    );
    expect(p.ok && p.patch.actions).toEqual([
      {
        parallel: [{ sequence: [c.actions[0]] }, { sequence: [c.actions[2]] }],
      },
      c.actions[1],
    ]);
    expect(c).toEqual(before);
  });
  it.each([
    { condition: "state", entity_id: "light.a", state: "on" },
    { and: [{ condition: "state", entity_id: "light.a", state: "on" }] },
    { or: [] },
    { not: [] },
    { sequence: [{ action: "light.turn_on" }] },
    { if: [], then: [{ action: "light.turn_on" }] },
    { choose: [], default: [] },
    { repeat: { count: 2, sequence: [] } },
    { parallel: [{ action: "light.turn_on" }] },
    { wait_template: "{{ ready }}" },
    {
      wait_for_trigger: [
        { trigger: "state", entity_id: "binary_sensor.motion" },
      ],
    },
    { variables: { response: 4 } },
    { stop: "Done", enabled: false },
    { action: "calendar.get_events", response_variable: "events" },
    { action: "light.turn_on", data: { brightness: "{{ wait.remaining }}" } },
    { action: "light.turn_on", target: { entity_id: "{{ lamp }}" } },
    { action: "light.turn_on", enabled: "{{ should_run }}" },
    { action: "light.turn_on", data_template: { brightness: "{{ level }}" } },
    { delay: "{{ delay }}" },
    { delay: { minutes: "{{ duration }}" } },
    { action: "light.turn_on", unknown_option: true },
  ])(
    "does not move scope-sensitive blocks into parallel or cross them: %j",
    (row) => {
      for (const actions of [
        [row, { action: "light.turn_off" }],
        [{ action: "light.turn_on" }, row, { action: "light.turn_off" }],
      ]) {
        const config = { triggers: [], conditions: [], actions };
        const before = structuredClone(config);
        for (const [from, to] of [
          [0, actions.length - 1],
          [actions.length - 1, 0],
        ]) {
          const plan = planConnection(
            config,
            id("actions", from),
            id("actions", to),
            "parallel",
            "nb",
          );
          expect(plan.ok).toBe(false);
        }
        expect(config).toEqual(before);
      }
    },
  );
  it("can group static legacy actions and delays without changing their fields", () => {
    const config = {
      triggers: [],
      conditions: [],
      actions: [
        {
          service: "switch.turn_off",
          entity_id: ["switch.a"],
          alias: "Sockets",
          enabled: false,
        },
        { delay: { seconds: 3 }, note: "Pause" },
      ],
    };
    const plan = planConnection(
      config,
      id("actions", 0),
      id("actions", 1),
      "parallel",
      "nb",
    );
    expect(plan.ok && plan.patch.actions[0].parallel).toEqual([
      { sequence: [config.actions[0]] },
      { sequence: [config.actions[1]] },
    ]);
  });
  it("allows connecting after a stop whose enabled template can skip it", () => {
    const config = {
      triggers: [],
      conditions: [],
      actions: [
        { stop: "Conditional stop", enabled: "{{ stop_now }}" },
        { delay: 1 },
        { delay: 2 },
      ],
    };
    const plan = planConnection(
      config,
      id("actions", 0),
      id("actions", 2),
      "sequence",
      "nb",
    );
    expect(plan.ok && plan.patch.actions).toEqual([
      config.actions[0],
      config.actions[2],
      config.actions[1],
    ]);
  });
  it("does not bypass global requirements or connect actions back to triggers", () => {
    const c = {
      ...fixture(),
      conditions: [
        { condition: "state", entity_id: "switch.a", state: "on" },
        { condition: "template", value_template: "{{ ready }}" },
      ],
    };
    for (const [from, to] of [
      [id("triggers", 0), id("actions", 1)],
      [id("conditions", 0), id("actions", 1)],
      [id("actions", 0), id("triggers", 0)],
      [id("actions", 0), id("conditions", 0)],
    ])
      expect(planConnection(c, from, to, "sequence", "nb").ok).toBe(false);
    const p = planConnection(
      c,
      id("conditions", 1),
      id("actions", 1),
      "sequence",
      "nb",
    );
    expect(p.ok && p.patch.actions[0]).toEqual(c.actions[1]);
  });
  it("rejects self links, duplicate links, missing cards and outgoing active stops", () => {
    const c = fixture();
    for (const [from, to] of [
      [id("actions", 0), id("actions", 0)],
      [id("actions", 0), id("actions", 1)],
      ["missing", id("actions", 2)],
    ])
      expect(planConnection(c, from, to, "sequence", "en").ok).toBe(false);
    expect(
      planConnection(
        { ...c, actions: [{ stop: "" }, { delay: 3 }] },
        id("actions", 0),
        id("actions", 1),
        "sequence",
        "nb",
      ).ok,
    ).toBe(false);
    expect(
      planConnection(
        { ...c, actions: [{ variables: { a: 1 } }, { delay: 3 }] },
        id("actions", 0),
        id("actions", 1),
        "parallel",
        "nb",
      ).ok,
    ).toBe(false);
  });
});

describe("native event and condition links", () => {
  const morning = { trigger: "time", at: "07:00:00" };
  const evening = { platform: "time", at: "19:00:00" };
  const afterSix = { condition: "time", after: "18:00:00", alias: "After six" };
  const beforeNoon = { condition: "time", before: "12:00:00" };
  const weekday = { condition: "time", weekday: ["mon"] };
  const first = { alias: "First", delay: 1 };
  const second = { alias: "Second", delay: 2 };
  const third = { alias: "Third", delay: 3 };
  const flow = {
    triggers: [morning, evening],
    conditions: [afterSix, weekday, beforeNoon],
    actions: [first, second, third],
  };
  const action = (i: number) => id("actions", i);
  const check = (i: number) => id("conditions", i);
  const trigger = (i: number) => id("triggers", i);
  const run = (config: Record<string, any>, index: number) => {
    const home = { controls: [] } as unknown as Home;
    const s = createSimulationScenario(
      config,
      home,
      new Date(2026, 10, 9, index ? 19 : 7),
    );
    return simulateFlow(config, home, { ...s, triggerIndex: index });
  };

  it.each(["any", "all"] as const)(
    "groups requirements with %s while retaining the remaining checks",
    (mode) => {
      const before = structuredClone(flow);
      const p = planConnection(flow, check(0), check(2), mode, "nb");
      if (!p.ok) throw new Error(p.message);
      expect(p.patch).toEqual({
        conditions: [
          {
            condition: mode === "any" ? "or" : "and",
            conditions: [afterSix, beforeNoon],
          },
          weekday,
        ],
      });
      for (const i of [0, 1])
        expect(run({ ...flow, ...p.patch }, i).status).toBe(
          mode === "any" ? "completed" : "stopped",
        );
      expect(flow).toEqual(before);
    },
  );
  it.each([
    { condition: "or", conditions: [afterSix, beforeNoon], alias: "Window" },
    { or: [afterSix, beforeNoon], alias: "Window" },
  ])(
    "extends an existing OR group without nesting, changing syntax or losing extras",
    (group) => {
      const config = { ...flow, conditions: [weekday, group] };
      const p = planConnection(config, check(1), check(0), "any", "en");
      expect(p.ok && p.patch.conditions).toEqual([
        {
          ...group,
          ["or" in group ? "or" : "conditions"]: [
            afterSix,
            beforeNoon,
            weekday,
          ],
        },
      ]);
    },
  );
  it.each(["then", "else"] as const)(
    "turns a global requirement into a local %s branch in place",
    (mode) => {
      const c = { ...flow, conditions: [weekday, afterSix] };
      const p = planConnection(c, check(1), action(1), mode, "en");
      if (!p.ok) throw new Error(p.message);
      expect(p.patch.conditions).toEqual([weekday]);
      expect(p.patch.actions).toEqual([
        first,
        {
          if: [afterSix],
          then: [],
          else: [],
          [mode]: [second],
        },
        third,
      ]);
      for (const i of [0, 1]) {
        const r = run({ ...c, ...p.patch }, i);
        expect(r.status).toBe("completed");
        expect(r.events.at(-1)?.at).toBe(
          i === (mode === "then" ? 1 : 0) ? 6000 : 4000,
        );
      }
    },
  );
  it("appends to both sides of a decision from either direction and keeps branch settings", () => {
    const block = {
      alias: "Decision",
      if: [afterSix],
      then: [first],
      note: "Preserve",
    };
    const c = { ...flow, conditions: [], actions: [second, block, third] };
    const p = planConnection(c, action(1), action(0), "else", "nb");
    if (!p.ok) throw new Error(p.message);
    const q = planConnection(
      { ...c, ...p.patch },
      action(0),
      action(1),
      "then",
      "nb",
    );
    if (!q.ok) throw new Error(q.message);
    expect(q.patch.actions).toEqual([
      { ...block, then: [first, third], else: [second] },
    ]);
    expect(run({ ...c, ...q.patch }, 0).events.at(-1)?.at).toBe(2000);
    expect(run({ ...c, ...q.patch }, 1).events.at(-1)?.at).toBe(4000);
  });
  it("adds to an existing parallel block and rejoins at the longest branch", () => {
    const block = { alias: "All", parallel: [first, { sequence: [second] }] };
    const c = { ...flow, conditions: [], actions: [third, block] };
    const p = planConnection(c, action(1), action(0), "parallel", "nb");
    if (!p.ok) throw new Error(p.message);
    expect(p.patch.actions).toEqual([
      { ...block, parallel: [...block.parallel, { sequence: [third] }] },
    ]);
    expect(run({ ...c, ...p.patch }, 0).events.at(-1)?.at).toBe(3000);
  });
  it("assigns a stable, unique event id and restricts only the target action", () => {
    const c = {
      ...flow,
      triggers: [morning, { ...evening, id: "smarti_event_1" }],
      conditions: [weekday],
    };
    const before = structuredClone(c);
    const p = planConnection(c, trigger(0), action(1), "event", "nb");
    if (!p.ok) throw new Error(p.message);
    const eventId = p.patch.triggers[0].id;
    expect(eventId).toBe("smarti_event_2");
    expect(p.patch).toEqual({
      triggers: [{ ...morning, id: eventId }, c.triggers[1]],
      actions: [
        first,
        {
          if: [{ condition: "trigger", id: eventId }],
          then: [second],
          else: [],
        },
        third,
      ],
    });
    expect(run({ ...c, ...p.patch }, 0).events.at(-1)?.at).toBe(6000);
    expect(run({ ...c, ...p.patch }, 1).events.at(-1)?.at).toBe(4000);
    expect(c).toEqual(before);
  });
  it("keeps global requirements in place when the chosen action is unreachable", () => {
    const c = { ...flow, actions: [{ stop: "End" }, first] };
    expect(planConnection(c, check(0), action(1), "then", "nb").ok).toBe(false);
    expect(planConnection(c, trigger(1), action(1), "event", "nb").ok).toBe(
      false,
    );
    const d = { ...flow, actions: [{ stop: "End", enabled: false }, first] };
    expect(planConnection(d, check(0), action(1), "else", "nb").ok).toBe(true);
  });
  it("reuses a unique explicit trigger id without rewriting triggers or unrelated templates", () => {
    const c = {
      ...flow,
      triggers: [morning, { ...evening, id: "night" }],
      actions: [first, { delay: "{{ trigger.id }}" }],
    };
    const p = planConnection(c, trigger(1), action(0), "event", "en");
    if (!p.ok) throw new Error(p.message);
    expect(p.patch.triggers).toBeUndefined();
    expect(p.patch.actions[0].if).toEqual([
      { condition: "trigger", id: "night" },
    ]);
    expect(p.patch.actions[1]).toEqual(c.actions[1]);
  });
  it.each([
    { triggers: [morning] },
    { triggers: [{ ...morning, enabled: false }, evening] },
    { triggers: [morning, { triggers: [evening] }] },
    {
      triggers: [
        { ...morning, id: "same" },
        { ...evening, id: "same" },
      ],
    },
    { triggers: [morning, { ...evening, id: "0" }] },
    { conditions: [{ condition: "trigger", id: "0" }] },
    {
      actions: [first, { if: [{ condition: "trigger", id: ["0"] }], then: [] }],
    },
    { actions: [first, { delay: "{{ trigger.id }}" }] },
    { actions: [{ variables: { a: 0 } }] },
  ])(
    "does not rewrite a used implicit id, ambiguous start or unsafe target %j",
    (patch) => {
      expect(
        planConnection(
          { ...flow, ...patch },
          trigger(0),
          action(0),
          "event",
          "en",
        ).ok,
      ).toBe(false);
    },
  );
  it.each([
    { ...afterSix, enabled: false },
    { or: [afterSix, { ...beforeNoon, enabled: false }] },
    { condition: "template", value_template: "{{ ready }}" },
    { condition: "numeric_state", above: "{{ value }}" },
    { condition: "or", conditions: [] },
  ])("rejects disabled, empty or template-dependent conditions %j", (row) => {
    const config = { ...flow, conditions: [row, weekday] };
    expect(planConnection(config, check(0), check(1), "any", "nb").ok).toBe(
      false,
    );
    expect(planConnection(config, check(1), check(0), "all", "nb").ok).toBe(
      false,
    );
    expect(planConnection(config, check(0), action(0), "then", "nb").ok).toBe(
      false,
    );
  });
  it.each([
    { stop: "End" },
    { variables: { x: 1 } },
    { delay: "{{ amount }}" },
    { wait_template: "{{ ready }}" },
    { action: "switch.turn_on", response_variable: "status" },
  ])(
    "never moves actions across scope-sensitive steps %j or into disabled branches",
    (row) => {
      const decision = { if: [afterSix], then: [first] };
      const parallel = { parallel: [first, second] };
      const c = (actions: any[]) => ({ ...flow, actions });
      for (const [source, mode] of [
        [decision, "else"],
        [parallel, "parallel"],
      ] as const) {
        for (const actions of [
          [source, row, second],
          [source, row],
          [{ ...source, enabled: false }, second],
        ])
          expect(
            planConnection(
              c(actions),
              action(0),
              action(actions.length - 1),
              mode,
              "nb",
            ).ok,
          ).toBe(false);
      }
      expect(
        planConnection(c([row]), check(0), action(0), "then", "nb").ok,
      ).toBe(false);
    },
  );
});
