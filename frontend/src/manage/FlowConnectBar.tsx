import { ArrowRight, Link2, X } from "lucide-react";
import type { CanvasNode } from "./flowCanvasModel";
import type { ConnectionMode, ConnectionPlan } from "./flowConnections";

export function connectionModes(
  node: CanvasNode,
  row: any,
  config: Record<string, any>,
): ConnectionMode[] {
  const modes: ConnectionMode[] = ["sequence"];
  if (
    node.kind === "triggers" &&
    config.triggers.length > 1 &&
    config.actions.length
  )
    modes.push("event");
  if (node.kind === "conditions" && config.conditions.length > 1)
    modes.push("any", "all");
  if ((node.kind === "conditions" || row?.if) && config.actions.length)
    modes.push("then", "else");
  if (node.kind === "actions" && config.actions.length > 1 && !row?.if)
    modes.push("parallel");
  return modes;
}

export function FlowConnectBar({
  lang,
  nodes,
  from,
  target,
  modes,
  mode,
  pending,
  message,
  targets,
  title,
  onFrom,
  onTarget,
  onMode,
  onConfirm,
  onCancel,
}: {
  lang: string;
  nodes: CanvasNode[];
  from: string | null;
  target: string | null;
  modes: ConnectionMode[];
  mode: ConnectionMode;
  pending: ConnectionPlan | null;
  message: string;
  targets: Set<string>;
  title: (id: string) => string;
  onFrom: (id: string) => void;
  onTarget: (id: string) => void;
  onMode: (mode: ConnectionMode) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const types: Record<ConnectionMode, [string, string]> = {
    sequence: [
      t("Etter hverandre", "In sequence"),
      t(
        "Flytt et kort rett etter startkortet.",
        "Move a card directly after the source.",
      ),
    ],
    parallel: [
      t("Samtidig", "In parallel"),
      t(
        "Start flere handlinger sammen og vent til alle er ferdige.",
        "Start actions together and wait for all of them to finish.",
      ),
    ],
    any: [
      t("Minst ett", "Any"),
      t(
        "Fortsett når minst ett av kravene er oppfylt.",
        "Continue when at least one requirement is met.",
      ),
    ],
    all: [
      t("Alle", "All"),
      t(
        "Samle krav som alle må være oppfylt.",
        "Group requirements that must all be met.",
      ),
    ],
    then: [
      t("Hvis ja", "If yes"),
      t(
        "Kjør handlingen hvis kravet er oppfylt.",
        "Run the action if the condition is met.",
      ),
    ],
    else: [
      t("Hvis nei", "If no"),
      t(
        "Kjør handlingen hvis kravet ikke er oppfylt.",
        "Run the action if the condition isn't met.",
      ),
    ],
    event: [
      t("Kun ved denne", "Only this event"),
      t(
        "Bare denne hendelsen skal utløse den valgte handlingen.",
        "Only this event should trigger the selected action.",
      ),
    ],
  };
  return (
    <>
      <div className="canvas-connection-tools" hidden={!from}>
        {from && (
          <>
            <div className="flow-connect-pair">
              <Link2 size={18} aria-hidden="true" />
              <select
                aria-label={t("Koble fra kort", "Source card")}
                value={from}
                onChange={(e) => onFrom(e.target.value)}
              >
                {nodes.map((node, i) => (
                  <option key={node.id} value={node.id}>
                    {i + 1} · {title(node.id)}
                  </option>
                ))}
              </select>
              <ArrowRight size={16} aria-hidden="true" />
              <select
                aria-label={t("Koble til kort", "Target card")}
                value={target || ""}
                disabled={!targets.size && !target}
                onChange={(e) => onTarget(e.target.value)}
              >
                <option disabled value="">
                  {targets.size
                    ? t("Velg kort", "Select card")
                    : t("Ingen treff", "No matches")}
                </option>
                {nodes.map((node, i) =>
                  targets.has(node.id) || node.id === target ? (
                    <option key={node.id} value={node.id}>
                      {i + 1} · {title(node.id)}
                    </option>
                  ) : null,
                )}
              </select>
              <button
                type="button"
                aria-label={t("Avbryt kobling", "Cancel connection")}
                onClick={onCancel}
              >
                <X size={17} />
              </button>
            </div>
            <div role="group" aria-label={t("Koblingstype", "Connection type")}>
              {modes.map((key) => (
                <button
                  type="button"
                  key={key}
                  title={types[key][1]}
                  aria-pressed={mode === key}
                  onClick={() => onMode(key)}
                >
                  {types[key][0]}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div
        className={
          "canvas-connection-status" + (!from && !message ? " is-idle" : "")
        }
        role="status"
        aria-live="polite"
      >
        {from ? (
          <>
            <span>
              {target && (
                <b className="flow-connect-summary">
                  {title(from)} → {title(target)}
                </b>
              )}
              {pending?.message ||
                message ||
                (targets.size
                  ? types[mode][1]
                  : t(
                      "Ingen kort passer til denne koblingen. Velg en annen type eller et annet startkort.",
                      "No cards match this connection. Choose a different type or source card.",
                    ))}
            </span>
            {pending?.ok && (
              <button type="button" className="primary" onClick={onConfirm}>
                <Link2 size={15} />
                {t("Bekreft kobling", "Confirm connection")}
              </button>
            )}
          </>
        ) : (
          message && (
            <>
              <span>{message}</span>
              <button type="button" onClick={onCancel}>
                <X size={16} />
                {t("Lukk", "Close")}
              </button>
            </>
          )
        )}
      </div>
    </>
  );
}
