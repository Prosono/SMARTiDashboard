import { useState, type ReactNode } from "react";
import { Check, ChevronDown, Palette, X } from "lucide-react";
import type { Home } from "../types";
import {
  lightColors,
  flowLightOptions,
  updateFlowLightOption,
} from "./flowLightColorModel";
import "./flowLightColor.css";

export function FlowLightColor({
  home,
  row,
  lang,
  onChange,
  children,
}: {
  home: Home;
  row: Record<string, any>;
  lang: string;
  onChange: (row: Record<string, any>) => void;
  children: ReactNode;
}) {
  const options = flowLightOptions(row, home);
  const [expanded, setExpanded] = useState(!!options?.hex);
  if (!options) return children;
  const { color, hex, effects, effect } = options;
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const setColor = (next: string) =>
    onChange(updateFlowLightOption(row, options, "rgb_color", next));
  const custom = hex && !lightColors.some(([value]) => value === hex);
  return (
    <>
      {color && (
        <div className="flow-light-color">
          <div className="flow-light-heading">
            <button
              type="button"
              className="flow-add-inline"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {hex ? (
                <i style={{ backgroundColor: hex }} />
              ) : (
                <i className="flow-color-wheel" aria-hidden="true" />
              )}
              {t("Velg lysfarge", "Choose light color")}
              <ChevronDown size={16} />
            </button>
            {hex && (
              <button
                type="button"
                className="flow-icon-button"
                aria-label={t("Fjern lysfarge", "Remove light color")}
                onClick={() => {
                  setColor("");
                  setExpanded(false);
                }}
              >
                <X size={17} />
              </button>
            )}
          </div>
          {expanded && (
            <div
              className="flow-light-swatches"
              role="group"
              aria-label={t("Lysfarge", "Light color")}
            >
              {lightColors.map(([value, nb, en]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={hex === value}
                  aria-label={t(nb, en)}
                  title={t(nb, en)}
                  onClick={() => setColor(value)}
                >
                  <i style={{ backgroundColor: value }}>
                    {hex === value && <Check size={15} strokeWidth={3} />}
                  </i>
                </button>
              ))}
              <label
                data-selected={custom || undefined}
                title={t("Egen farge", "Custom color")}
              >
                <i style={custom ? { background: hex } : undefined}>
                  <Palette size={16} />
                </i>
                <input
                  type="color"
                  aria-label={t("Egen farge", "Custom color")}
                  value={hex || "#ffffff"}
                  onChange={(e) => setColor(e.currentTarget.value)}
                />
              </label>
            </div>
          )}
        </div>
      )}
      {options.unsupported.map((field) => (
        <div key={field} className="flow-form-explanation">
          <p>
            {field === "rgb_color"
              ? t(
                  "Ikke alle de valgte lysene støtter RGB-fargen.",
                  "Some selected lights do not support RGB color.",
                )
              : t(
                  "Ikke alle de valgte lysene støtter denne effekten.",
                  "Some selected lights do not support this effect.",
                )}
          </p>
          <button
            type="button"
            className="flow-add-inline"
            onClick={() =>
              onChange(updateFlowLightOption(row, options, field, ""))
            }
          >
            <X size={16} />
            {field === "rgb_color"
              ? t("Fjern lysfarge", "Remove light color")
              : t("Fjern lyseffekt", "Remove effect")}
          </button>
        </div>
      ))}
      {!hex && !options.unsupported.includes("rgb_color") && children}
      {effects.length > 0 && (
        <label className="flow-form-field">
          <span>{t("Lyseffekt", "Light effect")}</span>
          <select
            value={effect}
            onChange={(e) =>
              onChange(
                updateFlowLightOption(
                  row,
                  options,
                  "effect",
                  e.currentTarget.value,
                ),
              )
            }
          >
            <option value="">
              {t("Ikke endre effekt", "Leave effect unchanged")}
            </option>
            {effects.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}
