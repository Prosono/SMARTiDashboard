import { SettingsDialog } from "../home/SettingsDialog";
import {
  ArrowRight,
  GitFork,
  ListChecks,
  Split,
  Layers,
  ListFilter,
  Clock3,
  House,
  PersonStanding,
  Sunset,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Plus,
} from "lucide-react";
import type { CanvasNode } from "./flowCanvasModel";
import type { FlowKind } from "./flowPresentation";

export function FlowStart({
  lang,
  disabled,
  onAdd,
}: {
  lang: string;
  disabled: boolean;
  onAdd: (kind: FlowKind, preset?: string) => void;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const starters = [
    { id: "time", Icon: Clock3, title: t("Klokkeslett", "Time of day") },
    { id: "preset:sunset", Icon: Sunset, title: t("Solnedgang", "Sunset") },
    {
      id: "preset:motion",
      Icon: PersonStanding,
      title: t("Bevegelse", "Motion"),
    },
    { id: "preset:home", Icon: House, title: t("Hjemkomst", "Arrival") },
  ];
  return (
    <div className="studio-empty">
      <div className="flow-example" aria-hidden="true">
        <span>
          <Sunset size={19} />
          {t("Når", "When")}
        </span>
        <ArrowRight size={17} />
        <span>{t("Og", "And")}</span>
        <ArrowRight size={17} />
        <span>{t("Så", "Then")}</span>
      </div>
      <h3>{t("Hva skal starte flyten?", "What starts this flow?")}</h3>
      <p>
        {t(
          "Velg en hendelse. Deretter bestemmer du hva hjemmet skal gjøre.",
          "Pick an event, then choose what your home should do.",
        )}
      </p>
      <div className="flow-starters">
        {starters.map(({ id, Icon, title }) => (
          <button
            key={id}
            type="button"
            disabled={disabled}
            onClick={() => onAdd("triggers", id)}
          >
            <Icon size={23} />
            {title}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="flow-more-triggers"
        aria-label={t("Legg til hendelse", "Add event")}
        disabled={disabled}
        onClick={() => onAdd("triggers")}
      >
        <Plus size={17} />
        {t("Flere hendelser", "More events")}
      </button>
    </div>
  );
}

export function FlowNavigator({
  lang,
  nodes,
  current,
  jump,
  title,
}: {
  lang: string;
  nodes: CanvasNode[];
  current: string | null;
  jump: (index: number) => void;
  title: (node: CanvasNode) => string;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const index = nodes.findIndex((node) => node.id === current);
  return (
    <div
      className="flow-navigator"
      role="group"
      aria-label={t("Naviger i flyten", "Navigate flow")}
    >
      <button
        type="button"
        aria-label={t("Forrige kort", "Previous card")}
        disabled={index <= 0}
        onClick={() => jump(index - 1)}
      >
        <ChevronLeft size={17} />
      </button>
      <label>
        <MapPin size={15} aria-hidden="true" />
        <span>
          {index < 0
            ? t(
                `${nodes.length} kort`,
                `${nodes.length} ${nodes.length === 1 ? "card" : "cards"}`,
              )
            : `${index + 1} / ${nodes.length}`}
        </span>
        <select
          aria-label={t("Gå til kort", "Go to card")}
          title={t("Gå til kort", "Go to card")}
          value=""
          onChange={(event) => jump(Number(event.target.value))}
        >
          <option disabled value="">
            {t("Gå til kort", "Go to card")}
          </option>
          {nodes.map((node, i) => (
            <option key={node.id} value={i}>
              {i + 1} ·{" "}
              {node.kind === "triggers"
                ? t("Når", "When")
                : node.kind === "conditions"
                  ? t("Og", "And")
                  : t("Så", "Then")}{" "}
              · {title(node)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        aria-label={t("Neste kort", "Next card")}
        disabled={index === nodes.length - 1}
        onClick={() => jump(index + 1)}
      >
        <ChevronRight size={17} />
      </button>
    </div>
  );
}

export function FlowBranchMenu({
  lang,
  close,
  add,
}: {
  lang: string;
  close: () => void;
  add: (kind: FlowKind, type: string) => void;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const entries = [
    {
      type: "if",
      Icon: GitFork,
      title: t("Hvis / ellers", "If / otherwise"),
      hint: t(
        "Velg hva som skjer ved ja og ved nei.",
        "Set what happens for yes and for no.",
      ),
    },
    {
      type: "choose",
      Icon: Split,
      title: t("Flervalg", "Multiple paths"),
      hint: t(
        "Prøv valgene i rekkefølge. Første treff kjøres.",
        "Run the first matching option, in order.",
      ),
    },
    {
      type: "parallel",
      Icon: Layers,
      title: t("Kjør samtidig", "Run in parallel"),
      hint: t(
        "Start flere løp. Fortsett når alle er ferdige.",
        "Start multiple paths. Continue once all finish.",
      ),
    },
    {
      type: "or",
      Icon: ListFilter,
      title: t("Minst ett krav", "Any requirement"),
      hint: t(
        "Fortsett når ett eller flere krav stemmer.",
        "Continue if at least one requirement is met.",
      ),
    },
    {
      type: "and",
      Icon: ListChecks,
      title: t("Alle krav", "All requirements"),
      hint: t(
        "Fortsett bare hvis alle kravene stemmer.",
        "Continue only if every requirement is met.",
      ),
    },
  ];
  return (
    <SettingsDialog
      lang={lang}
      title={t("Legg til forgrening", "Add branch")}
      phoneSafeArea
      compact
      presentation="flow-step"
      onClose={close}
    >
      <div className="flow-branch-menu">
        {entries.map(({ type, Icon, title, hint }) => {
          const kind =
            type === "or" || type === "and" ? "conditions" : "actions";
          return (
            <button
              key={type}
              data-kind={kind}
              type="button"
              onClick={() => add(kind, type)}
            >
              <Icon size={22} />
              <span>
                <strong>{title}</strong>
                <small>{hint}</small>
              </span>
              <ChevronRight size={18} />
            </button>
          );
        })}
      </div>
    </SettingsDialog>
  );
}
