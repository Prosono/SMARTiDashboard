import type { Home } from "../types";
import { flowNarrative, type NarrativeKey } from "./flowNarrative";
import type { FlowPath } from "./flowStructure";

type Lane = {
  label: string;
  title: string;
  paths: string[];
  color: "yes" | "no" | "check" | "option";
};
const list = (value: any): any[] =>
  Array.isArray(value) ? value : value == null ? [] : [value];

// Reflect the actual nested action lists. These summaries are only a window
// into the draft, never a second graph to keep in sync with HA.
export function compactStep(
  row: any,
  summary: { title: string; detail: string },
) {
  if (typeof row?.alias === "string" && row.alias) return row.alias;
  if (
    (row?.condition === "time" ||
      row?.condition === "sun" ||
      (row?.trigger ?? row?.platform) === "time") &&
    summary.detail
  )
    return summary.detail.replace(/(\b\d{2}:\d{2}):00\b/g, "$1");
  if (row?.delay !== undefined || row?.trigger === "sun") return summary.title;
  return [summary.title, summary.detail].filter(Boolean).join(" · ");
}
function operatorKey(row: any) {
  const ops = ["or", "and", "not"];
  return ops.includes(row?.condition)
    ? "conditions"
    : ops.find((key) => Array.isArray(row?.[key]));
}

export function branchPreview(
  row: any,
  root: FlowPath,
  triggers: any[],
  home: Home,
  lang: string,
  recipients?: ReadonlyMap<string, string>,
) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const describe = (step: any, kind: NarrativeKey, depth = 0): string => {
    const operator = operatorKey(step);
    if (
      !step?.alias &&
      operator &&
      depth < 2 &&
      Array.isArray(step[operator]) &&
      step[operator].length
    ) {
      const op = step.condition ?? operator;
      const children = step[operator];
      const values = children
        .slice(0, 3)
        .map((item: any) => describe(item, "conditions", depth + 1));
      const text =
        values.join(op === "and" ? t(" og ", " and ") : t(" eller ", " or ")) +
        (children.length > 3 ? ` (+${children.length - 3})` : "");
      return op === "not"
        ? t("Ikke (", "Not (") + text + ")"
        : depth > 0
          ? "(" + text + ")"
          : text;
    }
    if (step?.condition === "trigger") {
      const names = triggers
        .filter((item, i) => list(step.id).includes(String(item?.id ?? i)))
        .map((item) =>
          compactStep(item, flowNarrative(item, "triggers", home, lang)),
        );
      if (names.length) return names.join(t(" eller ", " or "));
    }
    const summary = flowNarrative(step, kind, home, lang, recipients);
    return compactStep(step, summary);
  };
  const group = (value: any, kind: NarrativeKey) => {
    const items = list(value);
    return items.length
      ? describe(items[0], kind) +
          (items.length > 1 ? ` (+${items.length - 1})` : "")
      : "";
  };
  const lanes: Lane[] = [];
  const add = (
    label: string,
    value: any,
    path: FlowPath,
    color: Lane["color"],
    kind: NarrativeKey = "actions",
  ) => {
    lanes.push({
      color,
      label,
      title:
        group(value, kind) ||
        (kind === "conditions"
          ? t("Ingen krav", "No conditions")
          : t("Fortsett", "Continue")),
      paths: list(value).map((_, i) =>
        JSON.stringify([
          ...root,
          ...path,
          ...(Array.isArray(value) ? [i] : []),
        ]),
      ),
    });
  };
  if (row?.if) {
    add(t("Hvis", "If"), row.if, ["if"], "check", "conditions");
    add(t("Ja", "Yes"), row.then, ["then"], "yes");
    add(t("Nei", "No"), row.else, ["else"], "no");
  } else if (Array.isArray(row?.choose)) {
    row.choose.forEach((choice: any, i: number) => {
      const label =
        choice?.alias ||
        group(choice?.conditions, "conditions") ||
        t("Alltid", "Always");
      add(
        `${i + 1} · ${label}`,
        choice?.sequence,
        ["choose", i, "sequence"],
        "option",
      );
    });
    if (row.default)
      add(t("Ellers", "Otherwise"), row.default, ["default"], "no");
  } else if (Array.isArray(row?.parallel)) {
    row.parallel.forEach((branch: any, i: number) => {
      const path: FlowPath = ["parallel", i];
      if (branch?.sequence)
        add(
          branch.alias || t(`Løp ${i + 1}`, `Path ${i + 1}`),
          branch.sequence,
          [...path, "sequence"],
          "option",
        );
      else add(t(`Løp ${i + 1}`, `Path ${i + 1}`), branch, path, "option");
    });
  } else {
    const key = operatorKey(row);
    if (key && Array.isArray(row[key]))
      row[key].forEach((step: any, i: number) =>
        add(String(i + 1), step, [key, i], "check", "conditions"),
      );
  }
  return lanes;
}
