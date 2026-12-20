import { Clapperboard, X } from "lucide-react";
import type { Home } from "../types";
import { usable } from "./homeModel";

export type SceneSelection = {
  ids: string[];
  onChange: (ids: string[]) => void;
};

// Keep references to existing scenes. Their devices and settings stay editable
// in Home Assistant, including scenes that have no editable configuration ID.
export function RoutineScenes({
  home,
  lang,
  ids,
  onChange,
  primary,
  label,
}: SceneSelection & {
  home: Home;
  lang: string;
  primary?: string;
  label: string;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const scenes = new Map(
    home.controls.filter((c) => c.domain === "scene").map((c) => [c.id, c]),
  );
  const available = [...scenes.values()]
    .filter((c) => c.id !== primary && !ids.includes(c.id))
    .sort((a, b) => a.name.localeCompare(b.name, lang));
  if (!available.length && !ids.length) return null;
  function sceneName(id: string) {
    const c = scenes.get(id);
    if (!c) return t("Mangler scene", "Missing scene");
    const room = home.areas.find((area) => area.area_id === c.area_id)?.name;
    return [c.name, room, !usable(c) && t("Utilgjengelig", "Unavailable")]
      .filter(Boolean)
      .join(" · ");
  }
  return (
    <div className="routine-scenes">
      {ids.map((id) => (
        <div key={id}>
          <Clapperboard aria-hidden="true" size={18} />
          <span>{sceneName(id)}</span>
          <button
            type="button"
            aria-label={t(`Fjern ${sceneName(id)}`, `Remove ${sceneName(id)}`)}
            onClick={() => onChange(ids.filter((other) => other !== id))}
          >
            <X size={18} />
          </button>
        </div>
      ))}
      {!!available.length && ids.length < 15 && (
        <select
          aria-label={t(`Legg til scene i ${label}`, `Add scene to ${label}`)}
          value=""
          onChange={(event) => {
            if (event.target.value) onChange([...ids, event.target.value]);
          }}
        >
          <option value="" disabled>
            {t("+ Legg til scene", "+ Add scene")}
          </option>
          {available.map((c) => (
            <option key={c.id} disabled={!usable(c)} value={c.id}>
              {sceneName(c.id)}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
