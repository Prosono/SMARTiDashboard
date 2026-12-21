import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  GitBranch,
  Layers,
  Plus,
  Trash2,
} from "lucide-react";
import type { Home } from "../types";
import { FlowTree } from "./FlowTree";
import type { FlowKind } from "./flowPresentation";
import { flowRecord, updateFlowValue } from "./flowInspectorModel";
import { has, readFlowPath, type FlowPath } from "./flowStructure";
import "./flowBranchEditor.css";

export function canEditBranches(row: unknown) {
  if (!flowRecord(row)) return false;
  const keys = ["if", "choose", "parallel"].filter((key) => has(row, key));
  if (keys.length !== 1) return false;
  const value = row[keys[0]];
  return keys[0] === "if" || (Array.isArray(value) && value.every(flowRecord));
}

type Props = {
  row: Record<string, any>;
  triggers: any[];
  path: FlowPath;
  home: Home;
  lang: string;
  recipientLabels?: ReadonlyMap<string, string>;
  disabled: boolean;
  onChange: (row: Record<string, any>) => void;
  onSelect: (path: FlowPath) => void;
  onAppend: (path: FlowPath, kind: FlowKind) => void;
};

// Only flatten the exact OR wrapper created by the switch below. Imported
// groups with aliases, enabled expressions etc. retain their own editable card.
function plainOr(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length === 1 &&
    value[0]?.condition === "or" &&
    Array.isArray(value[0].conditions) &&
    Object.keys(value[0]).length === 2
  );
}

export function FlowBranchEditor({
  triggers,
  row,
  path,
  lang,
  home,
  recipientLabels,
  disabled,
  onChange,
  onSelect,
  onAppend,
}: Props) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const [removing, setRemoving] = useState<number | null>(null);
  const editor = useRef<HTMLFieldSetElement>(null);
  const focusIndex = useRef<number | null>(null);
  const parallel = Array.isArray(row.parallel);
  const key = parallel ? "parallel" : "choose";
  const options: Record<string, any>[] | undefined = row[key];
  const option = parallel ? t("Løp", "Run") : t("Valg", "Option");
  const Icon = parallel ? Layers : GitBranch;

  useLayoutEffect(() => {
    if (focusIndex.current === null) return;
    const moved = editor.current?.querySelector<HTMLElement>(
      `[data-option="${focusIndex.current}"]`,
    );
    moved?.focus({ preventScroll: true });
    moved?.scrollIntoView({ block: "start" });
    focusIndex.current = null;
  }, [options]);

  function updateOptions(next: Record<string, any>[], focus: number) {
    focusIndex.current = focus;
    setRemoving(null);
    onChange({ ...row, [key]: next });
  }

  function step(item: any, address: FlowPath, kind: FlowKind) {
    return (
      <FlowTree
        triggers={triggers}
        key={JSON.stringify(address)}
        row={item}
        path={[...path, ...address]}
        home={home}
        kind={kind}
        lang={lang}
        recipientLabels={recipientLabels}
        onSelect={onSelect}
        onAppend={onAppend}
        depth={3}
      />
    );
  }

  function group(
    address: FlowPath,
    title: string,
    kind: "actions" | "conditions" = "actions",
  ) {
    const value = readFlowPath(row, address);
    const requirements = kind === "conditions";
    const any = requirements && plainOr(value);
    const target = any ? [...address, 0, "conditions"] : address;
    const list = readFlowPath(row, target);
    return (
      <section className={`flow-path-group flow-${kind}`} aria-label={title}>
        <div className="flow-path-label">
          <h4>{title}</h4>
          {requirements && Array.isArray(list) && (list.length > 1 || any) && (
            <select
              aria-label={t("Kombiner krav", "Combine requirements")}
              value={any ? "or" : "and"}
              onChange={(event) =>
                onChange(
                  updateFlowValue(
                    row,
                    address,
                    event.target.value === "or"
                      ? [{ condition: "or", conditions: list }]
                      : list,
                  ),
                )
              }
            >
              <option value="and">
                {t("Alle må stemme", "All must match")}
              </option>
              <option value="or">
                {t("Minst ett må stemme", "Any can match")}
              </option>
            </select>
          )}
        </div>
        {Array.isArray(list)
          ? list.map((item, i) => step(item, [...target, i], kind))
          : list !== undefined && step(list, target, kind)}
        {requirements && Array.isArray(list) && !list.length && (
          <p className="flow-path-warning">
            {any
              ? t(
                  "Legg til et krav for at denne veien skal kunne kjøre.",
                  "Add a requirement so this path can run.",
                )
              : t(
                  "Uten krav passer denne veien alltid.",
                  "Without requirements, this path always matches.",
                )}
          </p>
        )}
        <button
          type="button"
          className="flow-path-add"
          onClick={() => onAppend([...path, ...target], kind)}
        >
          <Plus size={17} />
          {requirements
            ? t("Legg til krav", "Add requirement")
            : t("Legg til handling", "Add action")}
        </button>
      </section>
    );
  }

  return (
    <fieldset className="flow-paths" ref={editor} disabled={disabled}>
      <legend>
        <Icon size={17} />
        {t("Stegene inni", "Steps inside")}
        {options && (
          <button
            type="button"
            disabled={disabled}
            className="flow-path-new"
            onClick={() =>
              updateOptions(
                [
                  ...options,
                  parallel
                    ? { sequence: [] }
                    : { conditions: [], sequence: [] },
                ],
                options.length,
              )
            }
          >
            <Plus size={18} />
            {parallel
              ? t("Legg til løp", "Add run")
              : t("Legg til et valg", "Add an option")}
          </button>
        )}
      </legend>
      {options ? (
        <>
          {options.map((branch, i) => {
            const label = option + " " + (i + 1);
            const move = (delta: number) => {
              const next = [...options];
              [next[i], next[i + delta]] = [next[i + delta], next[i]];
              updateOptions(next, i + delta);
            };
            return (
              <section className="flow-path-option" key={i} aria-label={label}>
                <div
                  className="flow-path-toolbar"
                  data-option={i}
                  tabIndex={-1}
                  role="group"
                  aria-label={label}
                >
                  <strong>{label}</strong>

                  {(branch.alias === undefined ||
                    typeof branch.alias === "string") && (
                    <input
                      className="flow-path-name"
                      value={branch.alias ?? ""}
                      aria-label={
                        parallel
                          ? t(`Navn på løp ${i + 1}`, `Run ${i + 1} name`)
                          : t(`Navn på valg ${i + 1}`, `Option ${i + 1} name`)
                      }
                      placeholder={
                        parallel
                          ? t(
                              "Navn på løpet (valgfritt)",
                              "Run name (optional)",
                            )
                          : t(
                              "Navn på valget (valgfritt)",
                              "Option name (optional)",
                            )
                      }
                      onChange={(event) =>
                        onChange(
                          updateFlowValue(
                            row,
                            [key, i, "alias"],
                            event.target.value,
                            !event.target.value,
                          ),
                        )
                      }
                    />
                  )}
                  {!parallel && options.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={i === 0}
                        onClick={() => move(-1)}
                        aria-label={t(
                          `Flytt valg ${i + 1} opp`,
                          `Move option ${i + 1} up`,
                        )}
                      >
                        <ArrowUp size={17} />
                      </button>
                      <button
                        type="button"
                        disabled={i === options.length - 1}
                        onClick={() => move(1)}
                        aria-label={t(
                          `Flytt valg ${i + 1} ned`,
                          `Move option ${i + 1} down`,
                        )}
                      >
                        <ArrowDown size={17} />
                      </button>
                    </>
                  )}
                  {options.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setRemoving(i)}
                      aria-label={t("Fjern ", "Remove ") + label.toLowerCase()}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
                {removing === i && (
                  <div className="flow-path-confirm">
                    <button
                      type="button"
                      onClick={() =>
                        updateOptions(
                          options.filter((_, k) => k !== i),
                          Math.min(i, options.length - 2),
                        )
                      }
                    >
                      {parallel
                        ? t("Fjern hele løpet", "Remove entire run")
                        : t("Fjern hele valget", "Remove entire option")}
                    </button>
                    <button type="button" onClick={() => setRemoving(null)}>
                      {t("Avbryt", "Cancel")}
                    </button>
                  </div>
                )}
                {!parallel &&
                  group([key, i, "conditions"], t("Hvis", "If"), "conditions")}
                {parallel &&
                (!has(branch, "sequence") ||
                  Object.keys(branch).some(
                    (k) => !["alias", "sequence"].includes(k),
                  ))
                  ? step(branch, [key, i], "actions")
                  : group(
                      [key, i, "sequence"],
                      parallel
                        ? t("I rekkefølge", "In order")
                        : t("Så", "Then"),
                    )}
              </section>
            );
          })}
          {!parallel &&
            group(
              ["default"],
              t(
                "Ellers · når ingen valg passer",
                "Otherwise · when no option matches",
              ),
            )}
        </>
      ) : (
        <>
          {group(["if"], t("Hvis", "If"), "conditions")}
          {group(["then"], t("Ja · gjør dette", "Yes · do this"))}
          {group(
            ["else"],
            t("Ellers · gjør dette i stedet", "Otherwise · do this instead"),
          )}
        </>
      )}
    </fieldset>
  );
}
