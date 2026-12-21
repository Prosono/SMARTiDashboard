import { useContext, useState } from "react";
import {
  Briefcase,
  ChevronLeft,
  ChevronRight,
  House,
  LayoutGrid,
  Moon,
  Plane,
  Play,
  Plus,
  Settings2,
  Sparkles,
} from "lucide-react";
import type { HomePreferences } from "./HomeOverview";
import { InSettingsDialog } from "./SettingsDialog";
import { CardIcon, CardTitle } from "./CardPresentation";
import type { Control } from "../types";
import { usable } from "./homeModel";

const defaults = [
  { id: "home", nb: "Hjemme", en: "Home", Icon: House },
  { id: "away", nb: "Borte", en: "Away", Icon: Briefcase },
  { id: "night", nb: "Natt", en: "Night", Icon: Moon },
  { id: "holiday", nb: "Ferie", en: "Holiday", Icon: Plane },
];

export type Routine = {
  id: string;
  label: string;
  custom: boolean;
  Icon: typeof House;
  ids: string[];
};

export function routineList(
  pref: HomePreferences | undefined,
  lang: string,
): Routine[] {
  if (!pref) return [];
  // Older hubs only return bindings. An empty array on a newer hub is intentional.
  const items = pref.routines ?? defaults.map(({ id }) => ({ id, name: null }));
  return items.map(({ id, name }) => {
    const preset = defaults.find((item) => item.id === id);
    const primary = pref.modes[id];
    return {
      id,
      label: name || (lang === "en" ? preset?.en : preset?.nb) || id,
      custom: !!name,
      Icon: name ? Sparkles : (preset?.Icon ?? Sparkles),
      ids: primary ? [primary, ...(pref.mode_scenes?.[id] ?? [])] : [],
    };
  });
}

export const routinesPerPage = 4;

export function RoutineCard({
  routines,
  lang,
  canManage,
  canRun,
  disabled,
  current,
  setPage,
  resolve,
  configure,
  setup,
  run,
}: {
  routines: Routine[];
  lang: string;
  canManage: boolean;
  canRun: boolean;
  disabled: boolean;
  current: number;
  setPage: (index: number) => void;
  resolve: (key: string) => Control | undefined;
  configure: () => void;
  setup: (routine?: Routine) => void;
  run: (routine: Routine) => void;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const expanded = useContext(InSettingsDialog);
  const [query, setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase();
  const pages = Math.ceil(routines.length / routinesPerPage);
  const page = Math.max(0, Math.min(current, pages - 1));
  const start = page * routinesPerPage;
  const shown = expanded
    ? routines.filter(
        (r) => !search || r.label.toLocaleLowerCase().includes(search),
      )
    : routines.slice(start, start + routinesPerPage);
  return (
    <section className="home-grid-routines">
      <header>
        <CardIcon fallback={LayoutGrid} size={22} />
        <h2>
          <CardTitle>{t("Rutiner", "Routines")}</CardTitle>
        </h2>
        {pages > 1 && !expanded && (
          <div className="home-mode-pages">
            <button
              type="button"
              aria-label={t("Forrige rutiner", "Previous routines")}
              onClick={() => setPage((page + pages - 1) % pages)}
            >
              <ChevronLeft size={19} aria-hidden="true" />
            </button>
            <span aria-live="polite">
              {page + 1}/{pages}
            </span>
            <button
              type="button"
              aria-label={t("Neste rutiner", "Next routines")}
              onClick={() => setPage((page + 1) % pages)}
            >
              <ChevronRight size={19} aria-hidden="true" />
            </button>
          </div>
        )}
        {canManage && (
          <>
            {routines.length > 0 && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => setup()}
                title={t("Legg til rutine", "Add routine")}
                aria-label={t("Legg til rutine", "Add routine")}
              >
                <Plus size={20} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={configure}
              title={t("Administrer rutiner", "Manage routines")}
              aria-label={t("Velg rutiner", "Choose routines")}
            >
              <Settings2 size={18} aria-hidden="true" />
            </button>
          </>
        )}
      </header>
      {expanded && (pages > 2 || query) && (
        <input
          className="home-mode-search"
          type="search"
          aria-label={t("Søk i rutiner", "Search routines")}
          placeholder={t("Søk i rutiner", "Search routines")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <nav className="home-modes" aria-label={t("Hjemmemoduser", "Home modes")}>
        {!shown.length &&
          (search ? (
            <span className="home-mode-empty" role="status">
              {t("Ingen treff", "No matches")}
            </span>
          ) : canManage ? (
            <button
              type="button"
              disabled={disabled}
              className="home-mode-empty"
              onClick={() => setup()}
            >
              <Plus size={20} aria-hidden="true" />
              <span>{t("Legg til rutine", "Add routine")}</span>
            </button>
          ) : (
            <span className="home-mode-empty">
              {t("Ingen rutiner ennå", "No routines yet")}
            </span>
          ))}
        {shown.map((routine) => {
          const { id, label, Icon, ids } = routine;
          const targets = ids.map(resolve);
          const configured = ids.length > 0;
          const missing = targets.some((c) => !c || !usable(c));
          const action = missing
            ? t("Utilgjengelig", "Unavailable")
            : configured
              ? t("Kjør rutine", "Run routine")
              : t("Lag rutine", "Create routine");
          return (
            <button
              type="button"
              key={id}
              className={configured ? "mode-configured" : "mode-unconfigured"}
              aria-label={label + ": " + action}
              title={[
                label,
                ...targets.map(
                  (c) => c?.name || t("Utilgjengelig", "Unavailable"),
                ),
              ].join(" → ")}
              disabled={
                disabled || (configured ? !canRun || missing : !canManage)
              }
              onClick={() => (configured ? run(routine) : setup(routine))}
            >
              <Icon size={19} aria-hidden="true" />
              <span>
                <span className="home-mode-title">{label}</span>
                <small>{action}</small>
              </span>
              {configured && !missing && (
                <span className="mode-run" aria-hidden="true">
                  <Play size={21} fill="currentColor" />
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </section>
  );
}
