import { canvasModel, isUnconditionalStop } from "./flowCanvasModel";

export type ConnectionMode =
  "sequence" | "parallel" | "any" | "all" | "event" | "then" | "else";
export type ConnectionPlan =
  | { ok: false; message: string }
  | { ok: true; message: string; patch: Record<string, any> };

// Only move literal, independent actions into a new scope. A template
// may read `wait`, `repeat` or a response variable from a previous step; without
// evaluating HA's runtime we cannot prove that moving it preserves that scope.
const literal = (value: any): boolean => {
  if (typeof value === "string") return !/\{[{%#]/.test(value);
  if (Array.isArray(value)) return value.every(literal);
  if (value && typeof value === "object")
    return Object.entries(value).every(
      ([key, child]) => literal(key) && literal(child),
    );
  return true;
};
const common = ["alias", "note", "metadata", "enabled", "continue_on_error"];
const enabled = (row: any) =>
  row != null &&
  typeof row === "object" &&
  !Array.isArray(row) &&
  (row.enabled === undefined || row.enabled === true);
function independentAction(row: any): boolean {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  if (row.enabled !== undefined && typeof row.enabled !== "boolean")
    return false;
  if (
    row.continue_on_error !== undefined &&
    typeof row.continue_on_error !== "boolean"
  )
    return false;
  if (Object.hasOwn(row, "delay"))
    return (
      Object.keys(row).every((key) => [...common, "delay"].includes(key)) &&
      literal(row.delay)
    );
  const action = row.action ?? row.service;
  if (
    typeof action !== "string" ||
    !/^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(action) ||
    (Object.hasOwn(row, "action") && Object.hasOwn(row, "service"))
  )
    return false;
  return (
    Object.keys(row).every((key) =>
      [...common, "action", "service", "target", "entity_id", "data"].includes(
        key,
      ),
    ) &&
    literal(row.target) &&
    literal(row.entity_id) &&
    literal(row.data)
  );
}

// Preserve both the long and shorthand HA condition syntax when extending a
// group. A disabled requirement inside OR can make the whole group pass.
const operators = ["and", "or", "not"];
function safeRequirement(row: any): boolean {
  if (!enabled(row) || !literal(row)) return false;
  const op = row.condition ?? operators.find((key) => Object.hasOwn(row, key));
  if (operators.includes(op)) {
    const children = row.condition ? row.conditions : row[op];
    return (
      Array.isArray(children) &&
      children.length > 0 &&
      children.every(safeRequirement)
    );
  }
  return (
    [
      "state",
      "numeric_state",
      "time",
      "sun",
      "zone",
      "device",
      "trigger",
    ].includes(op) && !Object.hasOwn(row, "value_template")
  );
}

function simpleBlock(row: any, keys: string[]) {
  return (
    enabled(row) &&
    row.continue_on_error !== true &&
    Object.keys(row).every((key) => [...common, ...keys].includes(key)) &&
    literal(row)
  );
}
function canExtendIf(row: any): boolean {
  if (!simpleBlock(row, ["if", "then", "else"])) return false;
  const checks = Array.isArray(row.if) ? row.if : [row.if];
  return (
    checks.length > 0 &&
    checks.every(safeRequirement) &&
    Array.isArray(row.then) &&
    row.then.every(independentAction) &&
    (row.else === undefined ||
      (Array.isArray(row.else) && row.else.every(independentAction)))
  );
}
function canExtendParallel(row: any): boolean {
  return (
    simpleBlock(row, ["parallel"]) &&
    Array.isArray(row.parallel) &&
    row.parallel.length >= 2 &&
    row.parallel.every(
      (branch: any) =>
        independentAction(branch) ||
        (simpleBlock(branch, ["sequence"]) &&
          Array.isArray(branch.sequence) &&
          branch.sequence.every(independentAction)),
    )
  );
}

// HA defaults a missing trigger ID to its current index. Assign an explicit,
// persistent ID for a new link only if nothing can depend on that old value.
function newTriggerId(
  config: Record<string, any>,
  index: number,
  ids: string[],
) {
  if (!literal(config)) return null;
  const referenced = new Set<string>();
  function collect(value: any) {
    if (!value || typeof value !== "object") return;
    if (value.condition === "trigger") {
      for (const id of [value.id].flat()) referenced.add(String(id));
    }
    Object.values(value).forEach(collect);
  }
  collect(config);
  if (referenced.has(String(index))) return null;
  let n = index + 1;
  while (
    ids.includes(`smarti_event_${n}`) ||
    referenced.has(`smarti_event_${n}`)
  )
    n++;
  return `smarti_event_${n}`;
}

/** An event condition must continue to refer to the same trigger after reordering. */
export function eventReference(
  config: Record<string, any>,
  a: number,
  lang: string,
) {
  const triggers: any[] = config.triggers ?? [];
  const fail = (nb: string, en: string) => ({
    ok: false as const,
    message: lang === "en" ? en : nb,
  });
  const event = triggers[a];
  if (
    !enabled(event) ||
    triggers.some(
      (row: any) =>
        !(row?.trigger || row?.platform) ||
        row.triggers !== undefined ||
        (row.id !== undefined &&
          (typeof row.id !== "string" || !row.id.trim() || !literal(row.id))),
    )
  )
    return fail(
      "Velg en aktiv hendelse i en flyt uten grupperte hendelser eller dynamiske ID-er.",
      "Choose an enabled event in a flow without grouped events or dynamic IDs.",
    );
  const ids = triggers.map((row: any, i: number) => row.id ?? String(i));
  if (ids.indexOf(ids[a]) !== ids.lastIndexOf(ids[a]))
    return fail(
      "Flere hendelser deler denne ID-en. Gi hendelsen en unik ID først.",
      "Several events share this ID. Give this event a unique ID first.",
    );
  const id = event.id ?? newTriggerId(config, a, ids);
  if (!id)
    return fail(
      "En mal eller en kobling kan bruke hendelsens nåværende ID. Sjekk ID-en i avansert redigering først.",
      "A template or link may use this event's current ID. Review it in advanced editing first.",
    );
  return {
    ok: true as const,
    id: String(id),
    triggers:
      event.id !== undefined
        ? triggers
        : triggers.map((row, i) => (i === a ? { ...row, id } : row)),
  };
}

// Keep the block at the source position even if the target precedes it.
function combine(rows: any[], source: number, target: number, block: any) {
  return rows
    .map((row, i) => (i === source ? block : row))
    .filter((_, i) => i !== target);
}

// Wrap just the target, leaving both outcomes editable at the same position.
function branchAt(
  steps: any[],
  target: number,
  check: any,
  side: "then" | "else",
) {
  return steps.map((step, i) =>
    i === target ? { if: [check], then: [], else: [], [side]: [step] } : step,
  );
}

// Translate gestures to native HA blocks. Never store decorative
// edges that imply a different execution graph than the saved automation.
export function planConnection(
  config: Record<string, any>,
  from: string,
  to: string,
  mode: ConnectionMode,
  lang: string,
  graph = canvasModel(config, lang),
): ConnectionPlan {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const fail = (nb: string, en: string): ConnectionPlan => ({
    ok: false,
    message: t(nb, en),
  });
  const source = graph.nodes.find((n) => n.id === from);
  const target = graph.nodes.find((n) => n.id === to);
  if (!source || !target)
    return fail(
      "Kortet finnes ikke lenger. Velg på nytt.",
      "The card no longer exists. Select again.",
    );
  if (from === to)
    return fail(
      "Et kort kan ikke kobles til seg selv.",
      "A card cannot connect to itself.",
    );
  const a = source.path?.[1] as number;
  const b = target.path?.[1] as number;
  const requirements = config.conditions || [];
  const steps = config.actions || [];
  if (
    target.kind === "actions" &&
    (mode === "event" || mode === "then" || mode === "else")
  ) {
    if (!enabled(steps[b]) || !independentAction(steps[b]))
      return fail(
        "Velg en aktiv, enkel handling uten maler eller variabler.",
        "Select an active, simple action without templates or variables.",
      );
    if (steps.slice(0, b).some(isUnconditionalStop))
      return fail(
        "Et Stopp-kort avslutter flyten før denne handlingen.",
        "A Stop card ends the flow before this action.",
      );
  }
  if (mode === "event") {
    const triggers = config.triggers || [];
    if (
      source.kind !== "triggers" ||
      target.kind !== "actions" ||
      triggers.length < 2
    )
      return fail(
        "Koble én av flere starthendelser til en handling.",
        "Connect one of several starting events to an action.",
      );
    const reference = eventReference(config, a, lang);
    if (!reference.ok) return reference;
    const { id } = reference;
    return {
      ok: true,
      patch: {
        ...(reference.triggers !== triggers && {
          triggers: reference.triggers,
        }),
        actions: branchAt(steps, b, { condition: "trigger", id }, "then"),
      },
      message: t(
        "Handlingen kjøres bare ved denne hendelsen. Krav og rekkefølge er uendret.",
        "The action runs only for this event. Requirements and order stay unchanged.",
      ),
    };
  }
  if (mode === "any" || mode === "all") {
    if (source.kind !== "conditions" || target.kind !== "conditions")
      return fail(
        "Velg to krav for å lage en gruppe.",
        "Select two requirements to create a group.",
      );
    const left = requirements[a],
      right = requirements[b];
    if (!safeRequirement(left) || !safeRequirement(right))
      return fail(
        "Velg aktive krav uten maler, eller rediger gruppen i kortet.",
        "Choose active requirements without templates, or edit the group in its card.",
      );
    const op = mode === "any" ? "or" : "and";
    const key = left.condition === op ? "conditions" : op;
    const group = Array.isArray(left[key])
      ? { ...left, [key]: [...left[key], right] }
      : { condition: op, conditions: [left, right] };
    return {
      ok: true,
      patch: { conditions: combine(requirements, a, b, group) },
      message:
        mode === "any"
          ? t(
              "Minst ett krav i gruppen må være oppfylt. Andre krav gjelder fortsatt.",
              "At least one requirement in this group must match. Other requirements still apply.",
            )
          : t(
              "Alle krav i gruppen må være oppfylt. Andre krav gjelder fortsatt.",
              "All requirements in this group must match. Other requirements still apply.",
            ),
    };
  }
  if (mode === "then" || mode === "else") {
    if (
      target.kind !== "actions" ||
      !(
        source.kind === "conditions" ||
        (source.kind === "actions" && steps[a]?.if)
      )
    )
      return fail(
        "Koble et krav eller et Hvis-kort til en handling.",
        "Connect a requirement or an If card to an action.",
      );
    if (source.kind === "conditions") {
      const check = requirements[a];
      if (!safeRequirement(check))
        return fail(
          "Velg et aktivt krav uten maler.",
          "Select an active requirement without templates.",
        );
      return {
        ok: true,
        patch: {
          conditions: requirements.filter((_: any, i: number) => i !== a),
          actions: branchAt(steps, b, check, mode),
        },
        message:
          mode === "then"
            ? t(
                "Kravet flyttes til denne handlingen og sjekkes bare her. Handlingen kjøres ved ja.",
                "The requirement moves to this action and is checked only here. The action runs on Yes.",
              )
            : t(
                "Kravet flyttes til denne handlingen og sjekkes bare her. Handlingen kjøres ved nei.",
                "The requirement moves to this action and is checked only here. The action runs on No.",
              ),
      };
    }
    const block = steps[a];
    if (
      !canExtendIf(block) ||
      !steps.slice(Math.min(a, b) + 1, Math.max(a, b)).every(independentAction)
    )
      return fail(
        "Denne koblingen kan endre andre steg. Åpne Hvis-kortet og rediger grenen der.",
        "This connection could affect other steps. Open the If card and edit the branch there.",
      );
    return {
      ok: true,
      patch: {
        actions: combine(steps, a, b, {
          ...block,
          [mode]: [...(block[mode] ?? []), steps[b]],
        }),
      },
      message:
        mode === "then"
          ? t(
              "Handlingen flyttes til slutten av Ja-grenen og kjøres bare når kravene er oppfylt.",
              "The action moves to the end of the Yes branch and only runs if the requirements are met.",
            )
          : t(
              "Handlingen flyttes til slutten av Nei-grenen og kjøres bare når kravene ikke er oppfylt.",
              "The action moves to the end of the No branch and only runs if the requirements are not met.",
            ),
    };
  }
  if (mode === "parallel") {
    if (source.kind !== "actions" || target.kind !== "actions")
      return fail(
        "Samtidig krever to handlingskort.",
        "Parallel requires two action cards.",
      );
    const block = steps[a];
    const extend = canExtendParallel(block);
    // Also check intervening steps: moving a later action before an existing
    // condition, wait or variable assignment could bypass its requirement.
    if (
      (!extend && !independentAction(block)) ||
      (extend && !enabled(steps[b])) ||
      !independentAction(steps[b]) ||
      !steps.slice(Math.min(a, b) + 1, Math.max(a, b)).every(independentAction)
    )
      return fail(
        "Disse stegene bruker krav, venting, beregninger eller verdier fra andre steg. Behold rekkefølgen, eller lag en egen Samtidig-gren og velg innholdet der.",
        "These steps use requirements, waits, calculations or values from other steps. Keep their order, or create a separate parallel block and choose its contents there.",
      );
    const branch = { sequence: [steps[b]] };
    const actions = combine(
      steps,
      a,
      b,
      extend
        ? { ...block, parallel: [...block.parallel, branch] }
        : { parallel: [{ sequence: [block] }, branch] },
    );
    return {
      ok: true,
      patch: { actions },
      message: t(
        "Handlingen flyttes til en egen gren på det første kortets plass. Alle grener starter sammen. Neste steg venter til alle er ferdige.",
        "The action moves to a separate branch at the source card. All branches start together. The next step waits for them to finish.",
      ),
    };
  }
  if (graph.edges.some((e) => e.from === from && e.to === to))
    return fail(
      "Disse kortene er allerede koblet sammen.",
      "These cards are already connected.",
    );
  if (target.kind === "triggers" || target.kind === "gate")
    return fail(
      "Hendelser er alternative startpunkter. Koble fra en hendelse til første krav eller handling.",
      "Events are alternative starting points. Connect an event to the first requirement or action.",
    );
  if (target.kind !== "conditions" && target.kind !== "actions")
    return fail(
      "Velg et krav eller en handling.",
      "Choose a requirement or an action.",
    );
  const key = target.kind;
  const rows = config[key] as any[];
  const targetIndex = target.path![1] as number;
  const sourceIndex = source.path?.[1] as number | undefined;
  let insertAfter: number;
  if (source.kind === key) {
    if (key === "actions" && isUnconditionalStop(rows[sourceIndex!]))
      return fail(
        "Et aktivt Stopp-kort avslutter løpet. Koble fra et annet kort.",
        "An active Stop ends the run. Connect from a different card.",
      );
    insertAfter = sourceIndex!;
  } else if (
    source.kind === "triggers" &&
    (key === "conditions" || !(config.conditions || []).length)
  ) {
    insertAfter = -1;
  } else if (
    source.kind === "conditions" &&
    key === "actions" &&
    sourceIndex === config.conditions.length - 1
  ) {
    insertAfter = -1;
  } else {
    return fail(
      "Alle krav må sjekkes før handlingene. Koble fra siste krav, eller koble kort av samme type.",
      "All requirements must be checked before actions. Connect from the last requirement, or between cards of the same type.",
    );
  }
  const result = rows.filter((_, index) => index !== targetIndex);
  const newIndex =
    insertAfter < 0 ? 0 : insertAfter - (targetIndex < insertAfter ? 1 : 0) + 1;
  result.splice(newIndex, 0, rows[targetIndex]);
  return {
    ok: true,
    patch: { [key]: result },
    message: t(
      "Alle hendelser starter samme løp. Målkortet flyttes rett etter kortet du kobler fra. De øvrige kortene beholder sin innbyrdes rekkefølge, og linjene kobles om. Ingen kort slettes.",
      "All events start the same sequence. The target moves directly after the source. Other cards keep their relative order and their connections are updated. No cards are deleted.",
    ),
  };
}
