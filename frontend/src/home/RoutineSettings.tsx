import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Control, Home } from "../types";
import { api } from "../api";
import { usable } from "./homeModel";
import type { Routine } from "./RoutineCard";
import { RoutineScenes } from "./RoutineScenes";

export function RoutineSettings({
  routines,
  home,
  lang,
  disabled,
  change,
  resolve,
  setup,
}: {
  routines: Routine[];
  home: Home;
  lang: string;
  disabled: boolean;
  change: (work: () => Promise<unknown>) => Promise<boolean>;
  resolve: (key: string) => Control | undefined;
  setup: (routine?: Routine) => void;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const [editing, edit] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [filter, search] = useState("");
  const groups = [
    ["scene", t("Scener", "Scenes")],
    ["script", t("Skript", "Scripts")],
    ["automation", t("Automasjoner", "Automations")],
  ].map(([domain, label]) => ({
    label,
    choices: home.controls.filter((c) => c.domain === domain),
  }));
  const visible = routines.filter(({ label }) =>
    label.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );
  return (
    <fieldset className="home-mode-settings" disabled={disabled}>
      <button type="button" className="home-mode-add" onClick={() => setup()}>
        <Plus size={19} aria-hidden="true" />
        {t("Legg til rutine", "Add routine")}
      </button>
      <p>
        {t(
          "Gi rutinene egne navn og velg hva de skal starte. Ekstra scener kjøres i rekkefølge etterpå.",
          "Name your routines and choose what they start. Extra scenes run afterwards in order.",
        )}
      </p>
      {(routines.length > 6 || filter) && (
        <input
          type="search"
          value={filter}
          onChange={(e) => search(e.target.value)}
          aria-label={t("Søk i rutiner", "Search routines")}
          placeholder={t("Søk i rutiner", "Search routines")}
        />
      )}
      {!visible.length && filter && <p>{t("Ingen treff", "No matches")}</p>}
      {visible.map((routine) => {
        const { id, label, Icon, ids } = routine;
        const [stored, ...extras] = ids;
        const primary = stored && (resolve(stored)?.id ?? stored);
        const path = "home/modes/" + id;
        const update = (control_id: string | null, scene_ids: string[]) =>
          change(() => api(path, "PUT", { control_id, scene_ids }));
        const remove = async () => {
          if (
            !window.confirm(
              t(
                `Fjerne «${label}» fra Rutiner for alle i hjemmet? Scener, skript og automasjoner beholdes.`,
                `Remove “${label}” from Routines for everyone in this home? Scenes, scripts and automations are kept.`,
              ),
            )
          )
            return;
          if (await change(() => api(path, "DELETE"))) edit(null);
        };
        return (
          <div className="home-mode-binding" key={id}>
            {editing === id ? (
              <form
                className="home-mode-name"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (
                    name.trim() &&
                    (await change(() =>
                      api(path, "PATCH", { name: name.trim() }),
                    ))
                  )
                    edit(null);
                }}
              >
                <input
                  autoFocus
                  maxLength={80}
                  value={name}
                  required
                  aria-label={t("Rutinenavn", "Routine name")}
                  onChange={(e) => setName(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={!name.trim() || name.trim() === label}
                  aria-label={t("Lagre navn", "Save name")}
                >
                  <Check size={19} />
                </button>
                <button
                  type="button"
                  aria-label={t("Avbryt", "Cancel")}
                  onClick={() => edit(null)}
                >
                  <X size={19} />
                </button>
              </form>
            ) : (
              <div className="home-mode-name">
                <Icon size={19} aria-hidden="true" />
                <strong>{label}</strong>
                <button
                  type="button"
                  title={t("Gi nytt navn", "Rename")}
                  aria-label={t(`Gi «${label}» nytt navn`, `Rename “${label}”`)}
                  onClick={() => {
                    setName(label);
                    edit(id);
                  }}
                >
                  <Pencil size={17} />
                </button>
                <button
                  type="button"
                  title={t("Fjern rutine", "Remove routine")}
                  aria-label={t(
                    `Fjern rutinen «${label}»`,
                    `Remove routine “${label}”`,
                  )}
                  onClick={remove}
                >
                  <Trash2 size={17} />
                </button>
              </div>
            )}
            <select
              aria-label={t(`Rutine for ${label}`, `Routine for ${label}`)}
              value={primary || ""}
              onChange={(e) => {
                const selected = e.target.value || null;
                if (
                  !selected &&
                  extras.length &&
                  !window.confirm(
                    t(
                      "Fjerne alle handlingene fra rutinen? Scenene beholdes.",
                      "Remove all actions from the routine? The scenes will be kept.",
                    ),
                  )
                )
                  return;
                void update(selected, selected ? extras : []);
              }}
            >
              <option value="">
                {t("Ikke konfigurert", "Not configured")}
              </option>
              {primary && !resolve(primary) && (
                <option disabled value={primary}>
                  {t("Utilgjengelig", "Unavailable")}
                </option>
              )}
              {groups.map(
                ({ label: group, choices }) =>
                  choices.length > 0 && (
                    <optgroup label={group} key={group}>
                      {choices
                        .filter((c) => !extras.includes(c.id))
                        .map((c) => (
                          <option key={c.id} value={c.id} disabled={!usable(c)}>
                            {c.name}
                          </option>
                        ))}
                    </optgroup>
                  ),
              )}
            </select>
            {primary && (
              <RoutineScenes
                home={home}
                lang={lang}
                label={label}
                primary={primary}
                ids={extras}
                onChange={(ids) => void update(primary, ids)}
              />
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
