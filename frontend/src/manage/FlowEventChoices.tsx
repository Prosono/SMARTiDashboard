import { Check } from "lucide-react";
import type { Home } from "../types";
import { FlowArtwork } from "./FlowArtwork";
import { eventReference } from "./flowConnections";
import { flowNarrative } from "./flowNarrative";

export function FlowEventChoices({
  config,
  original,
  row,
  home,
  lang,
  onChange,
}: {
  config: Record<string, any>;
  original?: any[];
  row: Record<string, any>;
  home: Home;
  lang: string;
  onChange: (ids: string[], triggers: any[]) => void;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const triggers: any[] = config.triggers;
  const ids = Array.isArray(row.id) ? row.id : [row.id];
  if (
    ids.some((id) => typeof id !== "string") ||
    triggers.some((item) => item?.triggers)
  )
    return (
      <p>
        {t(
          "Dette kravet kan redigeres i tekniske detaljer.",
          "Edit this condition in technical details.",
        )}
      </p>
    );
  const missing = ids.filter(
    (id) => !triggers.some((event, i) => String(event?.id ?? i) === id),
  );
  return (
    <fieldset className="flow-event-choices">
      <legend>{t("Starthendelser", "Starting events")}</legend>
      <p>
        {t(
          "Velg én eller flere. Det holder at én av dem startet flyten.",
          "Select one or more. Any of the selected events can start this path.",
        )}
      </p>
      {triggers.map((event, i) => {
        const ref = eventReference(config, i, lang);
        const id = String(event?.id ?? i);
        const active = ids.includes(id);
        const summary = flowNarrative(event, "triggers", home, lang);
        return (
          <button
            type="button"
            key={i}
            aria-pressed={active}
            disabled={!ref.ok}
            onClick={() => {
              if (!ref.ok) return;
              if (active) {
                const restore =
                  original?.[i] &&
                  original[i].id === undefined &&
                  event.id !== undefined;
                onChange(
                  ids.filter((value) => value !== id),
                  restore
                    ? triggers.map((item, index) =>
                        index === i ? original[i] : item,
                      )
                    : triggers,
                );
              } else onChange([...ids, ref.id], ref.triggers);
            }}
          >
            <FlowArtwork home={home} kind="triggers" row={event} size={34} />
            <span>
              <strong>{summary.title}</strong>
              <small>{ref.ok ? summary.detail : ref.message}</small>
            </span>
            <i>{active && <Check size={15} />}</i>
          </button>
        );
      })}
      {missing.length > 0 && (
        <p>
          {t(
            "En tidligere valgt hendelse mangler. Kontroller oppsettet under tekniske detaljer.",
            "A previously selected event is missing. Check the setup in technical details.",
          )}
        </p>
      )}
    </fieldset>
  );
}
