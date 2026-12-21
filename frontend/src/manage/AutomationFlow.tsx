import { Feedback } from "./shared";
import { flowLibraryIcon } from "./flowLibraryIcon";
import { FlowArtwork } from "./FlowArtwork";
import { flowCategories } from "./flowPresets";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Maximize2,
  Pencil,
  Undo2,
  Redo2,
  Minimize2,
  Save,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronRight,
  LayoutGrid,
  ListTree,
  Plus,
  Trash2,
  Zap,
  Filter,
  Play,
  FlaskConical,
} from "lucide-react";
import { FlowCanvas } from "./FlowCanvas";
import { FlowTree } from "./FlowTree";
import { FlowEventChoices } from "./FlowEventChoices";
import { FlowBranchEditor, canEditBranches } from "./FlowBranchEditor";
import { updateFlowValue } from "./flowInspectorModel";
import { FlowInspector } from "./FlowInspector";
import { flowNarrative, flowUsesPhoneNotifications } from "./flowNarrative";
import { useNotificationRecipients } from "./notificationRecipients";
import {
  flowGroups,
  readFlowPath,
  replaceFlowPath,
  type FlowPath,
} from "./flowStructure";
import { kindAtPath, type FlowKind } from "./flowPresentation";
import { flowLibrary, newFlowStep } from "./flowLibrary";
import { useFlowHistory } from "./useFlowHistory";
import { SettingsDialog } from "../home/SettingsDialog";
import type { Home } from "../types";
import "./flowDesign.css";
import "./flowStudio.css";
export type FlowKey = FlowKind;
export const flowSummary = flowNarrative;
type Config = Record<string, any>;
export function AutomationFlow({
  config: c,
  home,
  lang,
  patch,
  onAdvanced,
  saveMessage = "",
  saving = false,
  onTestingChange,
  startInCanvas = false,
}: {
  config: Config;
  home: Home;
  lang: string;
  patch: (c: Config) => void;
  onAdvanced: () => void;
  saveMessage?: string;
  saving?: boolean;
  onTestingChange?: (value: boolean) => void;
  startInCanvas?: boolean;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const actions = c.actions ?? c.action;
  const usesPhoneNotifications = useMemo(
    () => flowUsesPhoneNotifications(actions),
    [actions],
  );
  const { labels: recipientLabels } = useNotificationRecipients(
    lang,
    usesPhoneNotifications,
  );
  const [expanded, setExpanded] = useState(
    () => startInCanvas || window.innerWidth >= 1000,
  );
  const [testMode, setTestMode] = useState(false);
  useEffect(() => {
    onTestingChange?.(testMode);
    return () => onTestingChange?.(false);
  }, [testMode, onTestingChange]);
  const [view, setView] = useState<"canvas" | "structure">(
    startInCanvas ? "canvas" : "structure",
  );
  const [selected, setSelected] = useState<FlowPath | null>(null);
  const [trail, setTrail] = useState<FlowPath[]>([]);
  const stepTitle = useRef<HTMLDivElement>(null);
  const scrollPositions = useRef<number[]>([]);
  // Nested editors replace their parent dialog. Return to the same branch
  // instead of making the user scroll down a long list of options again.
  useLayoutEffect(() => {
    const body = stepTitle.current
      ?.closest("dialog")
      ?.querySelector(".dashboard-settings-content");
    if (!body) return;
    const depth = trail.length;
    body.scrollTop = scrollPositions.current[depth] ?? 0;
    const save = () => {
      scrollPositions.current[depth] = body.scrollTop;
    };
    body.addEventListener("scroll", save);
    return () => body.removeEventListener("scroll", save);
  }, [selected, trail.length]);
  const [adding, setAdding] = useState<{
    path: FlowPath;
    kind: FlowKey;
  } | null>(null);
  useEffect(() => {
    if (view !== "canvas" || !expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [view, expanded]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [valid, setValid] = useState(true);
  const [removing, setRemoving] = useState(false);
  // Keep a separate baseline for each nested editor. Going back to a parent
  // must not turn a child's edits into the parent's original value.
  const [originals, setOriginals] = useState<Config[]>([]);
  function remember(key: string | number, depth: number) {
    setOriginals((previous) => [
      ...previous.slice(0, depth),
      { [key]: c[key], triggers: c.triggers },
    ]);
  }
  function returnToParent() {
    setSelected(trail.at(-1) ?? null);
    setTrail(trail.slice(0, -1));
    setAdding(null);
    setValid(true);
    setRemoving(false);
  }
  const editingStep = !!selected || !!adding;
  const history = useFlowHistory(c, patch, editingStep);
  const historyDisabled = editingStep || testMode || saving;
  useEffect(() => {
    if (!expanded || view !== "canvas" || historyDisabled) return;
    function onKey(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.altKey ||
        !(event.metaKey || event.ctrlKey) ||
        (event.target instanceof Element &&
          event.target.closest(
            "input, textarea, select, [contenteditable], dialog",
          ))
      )
        return;
      const key = event.key.toLowerCase();
      if (key === "z" || key === "y") {
        event.preventDefault();
        history.restore(key === "y" || event.shiftKey);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, expanded, historyDisabled, history.restore]);
  useEffect(() => {
    setSearch("");
    setCategory("all");
  }, [adding]);
  const groups = [
    {
      key: "triggers" as const,
      title: t("Når dette skjer", "When this happens"),
      hint: t(
        "Én av hendelsene starter rutinen",
        "Any one event starts the routine",
      ),
      Icon: Zap,
    },
    {
      key: "conditions" as const,
      title: t("Og dette stemmer", "And this is true"),
      hint: t(
        "Alle krav må stemme akkurat da",
        "All requirements must be true at that moment",
      ),
      Icon: Filter,
    },
    {
      key: "actions" as const,
      title: t("Så gjør hjemmet dette", "Then your home does this"),
      hint: t("Stegene kjøres i denne rekkefølgen", "Steps run in this order"),
      Icon: Play,
    },
  ];
  function select(path: FlowPath, parents: FlowPath[] = []) {
    scrollPositions.current.length = parents.length;
    setTrail(parents);
    remember(path[0], parents.length);
    setSelected(path);
    setValid(true);
    setRemoving(false);
    setAdding(null);
  }
  function replace(path: FlowPath, value: any) {
    const next = replaceFlowPath(c, path, value);
    history.change({ [path[0]]: next[path[0]] });
  }
  function startAdd(path: FlowPath, kind: FlowKey, parents: FlowPath[] = []) {
    scrollPositions.current.length = parents.length;
    setTrail(parents);
    setSelected(null);
    setAdding({ path, kind });
  }
  function close() {
    if (valid) returnToParent();
  }
  function add(type: string, destination = adding) {
    if (!destination) return;
    if (!adding) scrollPositions.current = [];
    const previous = readFlowPath(c, destination.path);
    // HA permits scalar branches and omitted else/default paths. Materialise
    // them only after a card is chosen so cancelling the picker is lossless.
    const list = Array.isArray(previous)
      ? previous
      : previous === undefined
        ? []
        : [previous];
    const row = newFlowStep(destination.kind, type);
    const next = updateFlowValue(c, destination.path, [...list, row]);
    history.change({ [destination.path[0]]: next[destination.path[0]] });
    remember(destination.path[0], adding ? trail.length : 0);
    setSelected([...destination.path, list.length]);
    setValid(true);
    setAdding(null);
  }
  const row = selected ? readFlowPath(c, selected) : null;
  const editBranches = selected && canEditBranches(row);
  const kind = selected ? kindAtPath(selected) : "actions";
  const info = selected
    ? flowNarrative(row, kind, home, lang, recipientLabels, c.triggers)
    : null;
  const parent = selected ? readFlowPath(c, selected.slice(0, -1)) : null;
  const index = selected?.at(-1);
  function move(direction: number) {
    if (!selected || !Array.isArray(parent) || typeof index !== "number")
      return;
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= parent.length) return;
    const copy = [...parent];
    [copy[index], copy[nextIndex]] = [copy[nextIndex], copy[index]];
    replace(selected.slice(0, -1), copy);
    setSelected([...selected.slice(0, -1), nextIndex]);
  }
  return (
    <div
      className={`automation-flow flow-designer ${view === "canvas" && expanded ? "canvas-expanded" : ""}`}
    >
      <div className="flow-intro">
        <label>
          {t("Navn på rutinen", "Routine name")}
          <input
            required={view !== "canvas" || !expanded}
            aria-label={t("Navn", "Name")}
            value={c.alias || ""}
            maxLength={200}
            placeholder={t(
              "For eksempel: Kveldslys i stuen",
              "For example: Evening lights in the living room",
            )}
            onChange={(e) => patch({ alias: e.target.value })}
          />
        </label>
        <p>
          {t(
            "Les fra når til så. Trykk på et kort for å tilpasse det. Endringene tas i bruk når du lagrer automasjonen.",
            "Read from when to then. Select a card to customize it. Changes take effect when you save the automation.",
          )}
        </p>
      </div>
      <div
        className="flow-story"
        aria-label={t("Slik fungerer rutinen", "How the routine works")}
      >
        {groups.map(({ key, title, Icon }, i) => {
          const count = c[key].filter((r: any) => r?.enabled !== false).length;
          return (
            <div key={key} className={`flow-story-part flow-${key}`}>
              <span className="flow-story-number">{i + 1}</span>
              <div>
                <span>
                  <Icon size={16} />
                  {title}
                </span>
                <strong>
                  {key === "triggers"
                    ? t(
                        `${count} hendelser kan starte`,
                        `${count} events can start`,
                      )
                    : key === "conditions"
                      ? count
                        ? t(
                            `${count} krav sjekkes`,
                            `${count} requirements checked`,
                          )
                        : t("Ingen ekstra krav", "No extra requirements")
                      : t(
                          `${count} steg i planen`,
                          `${count} steps in the plan`,
                        )}
                </strong>
              </div>
              {i < 2 && <ChevronRight size={20} />}
            </div>
          );
        })}
      </div>
      <div className="flow-view-bar">
        <div
          className="flow-view-tabs"
          role="group"
          aria-label={t("Flytoppsett", "Flow layout")}
        >
          <button
            type="button"
            aria-pressed={view === "structure"}
            aria-label={t("Steg for steg", "Step by step")}
            title={t("Steg for steg", "Step by step")}
            onClick={() => {
              setTestMode(false);
              setView("structure");
            }}
          >
            <ListTree size={18} />
            <span>{t("Steg for steg", "Step by step")}</span>
            <span className="flow-short-label">{t("Steg", "Steps")}</span>
          </button>
          <button
            type="button"
            aria-pressed={view === "canvas"}
            aria-label={t("Fri arbeidsflate", "Free canvas")}
            title={t("Fri arbeidsflate", "Free canvas")}
            onClick={() => {
              if (view !== "canvas") setExpanded(true);
              setView("canvas");
            }}
          >
            <LayoutGrid size={18} />
            <span>{t("Fri arbeidsflate", "Free canvas")}</span>
            <span className="flow-short-label">{t("Flyt", "Flow")}</span>
          </button>
        </div>
        {view === "canvas" && !testMode && (
          <div className="flow-history">
            <button
              type="button"
              disabled={historyDisabled || !history.canUndo}
              aria-label={t("Angre", "Undo")}
              title={t("Angre siste stegendring", "Undo last step change")}
              onClick={() => history.restore(false)}
            >
              <Undo2 size={18} />
            </button>
            <button
              type="button"
              disabled={historyDisabled || !history.canRedo}
              aria-label={t("Gjør om", "Redo")}
              title={t("Gjør om stegendringen", "Redo step change")}
              onClick={() => history.restore(true)}
            >
              <Redo2 size={18} />
            </button>
          </div>
        )}
        <button
          type="button"
          className="flow-test-toggle"
          aria-label={
            testMode
              ? t("Avslutt test", "Exit test")
              : t("Testmodus", "Test mode")
          }
          title={
            testMode
              ? t("Avslutt test", "Exit test")
              : t("Testmodus", "Test mode")
          }
          aria-pressed={testMode}
          disabled={!!selected || !!adding || saving}
          onClick={() => {
            setView("canvas");
            setTestMode((v) => !v);
          }}
        >
          <FlaskConical size={18} />
          <span>
            {testMode
              ? t("Avslutt test", "Exit test")
              : t("Testmodus", "Test mode")}
          </span>
        </button>
        {view === "canvas" && expanded ? (
          <div className="flow-title-field">
            <Pencil size={16} aria-hidden="true" />
            <input
              className="flow-workspace-name"
              readOnly={testMode}
              required
              aria-label={t("Navn på flyten", "Flow name")}
              value={c.alias || ""}
              maxLength={200}
              placeholder={t("Ny automasjon", "New automation")}
              onChange={(e) => patch({ alias: e.target.value })}
            />
          </div>
        ) : (
          <span className="flow-workspace-title">
            {c.alias || t("Ny automasjon", "New automation")}
          </span>
        )}
        {view === "canvas" && (
          <div className="flow-focus-actions">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-pressed={expanded}
              title={
                expanded
                  ? t("Vanlig størrelse", "Restore size")
                  : t("Utvid arbeidsflate", "Expand workspace")
              }
              aria-label={
                expanded
                  ? t("Vanlig størrelse", "Restore size")
                  : t("Utvid arbeidsflate", "Expand workspace")
              }
            >
              {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
              {!expanded && t("Utvid arbeidsflate", "Expand workspace")}
            </button>
            {expanded && (
              <button
                type="button"
                className="primary"
                aria-label={
                  saving
                    ? t("Lagrer …", "Saving …")
                    : t("Lagre flyten", "Save flow")
                }
                disabled={saving || !!selected || !!adding || testMode}
                onClick={(e) =>
                  e.currentTarget
                    .closest("form")
                    ?.querySelector<HTMLButtonElement>(
                      ".editor-footer button.primary",
                    )
                    ?.click()
                }
              >
                <Save size={18} />
                {saving ? t("Lagrer …", "Saving …") : t("Lagre", "Save")}
              </button>
            )}
          </div>
        )}
      </div>
      {view === "canvas" && expanded && <Feedback message={saveMessage} />}
      <div className="flow-editor-shell">
        {view === "canvas" && (
          <FlowCanvas
            testMode={testMode}
            selected={selected}
            config={c}
            home={home}
            lang={lang}
            recipientLabels={recipientLabels}
            onSelect={(path) => {
              if (!selected || valid) select(path);
            }}
            onAdd={(key, preset) => {
              if (selected && !valid) return;
              if (preset) {
                setTrail([]);
                add(preset, { path: [key], kind: key });
              } else startAdd([key], key);
            }}
            canAdd={!selected || valid}
            onAddRow={(key, row) => {
              if (selected && !valid) return;
              const list = c[key];
              replace([key], [...list, row]);
              setTrail([]);
              remember(key, 0);
              setSelected([key, list.length]);
              setValid(true);
              setAdding(null);
            }}
            onRemove={(path) => {
              const list = readFlowPath(c, path.slice(0, -1));
              if (Array.isArray(list))
                replace(
                  path.slice(0, -1),
                  list.filter((_: any, i: number) => i !== path.at(-1)),
                );
            }}
            onConnect={history.change}
            historyRevision={history.revision}
          />
        )}
        {view === "structure" && (
          <div
            className="flow-board"
            aria-label={t("Automasjonsflyt", "Automation flow")}
          >
            {groups.map(({ key, title, hint, Icon }, g) => (
              <section key={key} className={`flow-lane flow-${key}`}>
                <header>
                  <span>
                    <Icon size={22} />
                  </span>
                  <div>
                    <small>
                      {t("DEL", "PART")} {g + 1}
                    </small>
                    <h2>{title}</h2>
                    <p>{hint}</p>
                  </div>
                  <span className="flow-lane-count">{c[key].length}</span>
                </header>
                <div className="flow-cards">
                  {c[key].map((item: any, i: number) => (
                    <div key={i} className="flow-step-wrap">
                      {i > 0 && (
                        <span className="flow-step-join">
                          {key === "triggers"
                            ? t("ELLER", "OR")
                            : key === "conditions"
                              ? t("OG", "AND")
                              : t("DERETTER", "THEN")}
                        </span>
                      )}
                      <FlowTree
                        triggers={c.triggers}
                        row={item}
                        path={[key, i]}
                        kind={key}
                        home={home}
                        lang={lang}
                        recipientLabels={recipientLabels}
                        onSelect={(path) => {
                          if (!selected || valid) select(path);
                        }}
                        onAppend={(path, kind) => startAdd(path, kind)}
                      />
                    </div>
                  ))}
                  {!c[key].length && (
                    <div className="flow-empty">
                      {key === "conditions"
                        ? t(
                            "Ingen ekstra krav. Rutinen går videre når en hendelse inntreffer.",
                            "No extra requirements. The routine continues when an event occurs.",
                          )
                        : key === "triggers"
                          ? t(
                              "Hva skal sette rutinen i gang?",
                              "What should start the routine?",
                            )
                          : t(
                              "Hva skal hjemmet gjøre for deg?",
                              "What should your home do for you?",
                            )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="flow-add"
                  onClick={() => startAdd([key], key)}
                >
                  <Plus size={18} />
                  {key === "triggers"
                    ? t("Legg til hendelse", "Add event")
                    : key === "conditions"
                      ? t("Legg til krav", "Add requirement")
                      : t("Legg til handling", "Add action")}
                </button>
              </section>
            ))}
          </div>
        )}
        {adding && (
          <SettingsDialog
            title={t("Hva vil du legge til?", "What would you like to add?")}
            phoneSafeArea
            lang={lang}
            onClose={returnToParent}
          >
            <div className="flow-library-intro">
              <p>
                {adding.kind === "triggers"
                  ? t(
                      "Velg hva som skal sette rutinen i gang.",
                      "Choose what starts the routine.",
                    )
                  : adding.kind === "conditions"
                    ? t(
                        "Velg et krav som må stemme før rutinen går videre.",
                        "Choose a requirement for the routine to continue.",
                      )
                    : t(
                        "Velg hva hjemmet skal gjøre, eller hvordan stegene skal kjøres.",
                        "Choose what your home does, or how the steps should run.",
                      )}
              </p>
              <input
                className="wide-input"
                aria-label={t("Søk etter kort", "Search cards")}
                placeholder={t(
                  "Søk etter lys, tid, temperatur …",
                  "Search lights, time, temperature …",
                )}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCategory("all");
                }}
              />
            </div>
            <div
              className="flow-library-categories"
              role="group"
              aria-label={t("Kortkategorier", "Card categories")}
            >
              {flowCategories
                .filter(
                  ([id]) =>
                    id === "all" ||
                    flowLibrary(adding.kind, lang).some(
                      (item) => item.category === id,
                    ),
                )
                .map(([id, nb, en]) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={category === id}
                    onClick={() => setCategory(id)}
                  >
                    {t(nb, en)}
                  </button>
                ))}
            </div>
            <p className="flow-library-note">
              {t(
                "Velg et forslag, og tilpass enhet og verdier i neste steg.",
                "Choose a suggestion, then customize devices and values in the next step.",
              )}
            </p>
            <div className="flow-card-library">
              {flowLibrary(adding.kind, lang)
                .filter(
                  (item) => item.id !== "trigger" || c.triggers.length > 0,
                )
                .filter((x) => category === "all" || x.category === category)
                .filter((x) =>
                  `${x.title} ${x.hint}`
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((item) => {
                  const Symbol = flowLibraryIcon(adding.kind, item.id);
                  return (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => add(item.id)}
                    >
                      <span>
                        <Symbol size={23} />
                      </span>
                      <div>
                        <strong>{item.title}</strong>
                        <small>{item.hint}</small>
                      </div>
                      <Plus size={17} />
                    </button>
                  );
                })}
            </div>
            {!flowLibrary(adding.kind, lang).some((x) =>
              `${x.title} ${x.hint}`
                .toLowerCase()
                .includes(search.toLowerCase()),
            ) && (
              <p className="quiet-notice">
                {t(
                  "Ingen kort passer søket. Prøv et annet ord.",
                  "No cards match. Try another word.",
                )}
              </p>
            )}
          </SettingsDialog>
        )}
        {selected && row !== undefined && (
          <SettingsDialog
            key={trail.length}
            presentation="flow-step"
            customHeading={
              <div ref={stepTitle} className={`flow-edit-summary flow-${kind}`}>
                <FlowArtwork row={row} kind={kind} home={home} size={48} />
                <div>
                  <small>
                    {kind === "triggers"
                      ? t("Når", "When")
                      : kind === "conditions"
                        ? t("Og", "And")
                        : t("Så", "Then")}
                    {Array.isArray(parent) &&
                      parent.length > 1 &&
                      typeof index === "number" && (
                        <>
                          {" "}
                          · {index + 1} {t("av", "of")} {parent.length}
                        </>
                      )}
                  </small>
                  <h2 title={info?.title}>{info?.title}</h2>
                  {info?.detail && <p title={info.detail}>{info.detail}</p>}
                </div>
              </div>
            }
            phoneSafeArea
            title={t("Tilpass steget", "Customize step")}
            lang={lang}
            onClose={close}
            footer={
              <>
                <button
                  type="button"
                  aria-label={t(
                    "Forkast endringer i steget",
                    "Discard step changes",
                  )}
                  onClick={() => {
                    const original = originals[trail.length];
                    if (
                      original &&
                      (c[selected[0]] !== original[selected[0]] ||
                        c.triggers !== original.triggers)
                    )
                      history.change(original);
                    returnToParent();
                  }}
                >
                  {t("Avbryt", "Cancel")}
                </button>
                <button
                  type="button"
                  className="primary compact"
                  aria-label={t("Ferdig med steget", "Done with step")}
                  disabled={!valid}
                  onClick={close}
                >
                  <Check size={17} aria-hidden="true" />
                  {t("Ferdig", "Done")}
                </button>
              </>
            }
          >
            {trail.length > 0 && (
              <button
                type="button"
                className="text-button"
                disabled={!valid}
                onClick={close}
              >
                <ArrowLeft size={17} />
                {t("Tilbake til forrige steg", "Back to parent step")}
              </button>
            )}
            <FlowInspector
              key={JSON.stringify(selected)}
              row={row}
              kind={kind}
              home={home}
              lang={lang}
              onValidityChange={setValid}
              onChange={(value) => replace(selected, value)}
              branchEditor={
                row?.condition === "trigger" ? (
                  <FlowEventChoices
                    config={c}
                    original={originals[trail.length]?.triggers}
                    row={row}
                    home={home}
                    lang={lang}
                    onChange={(id, triggers) => {
                      const next = replaceFlowPath(c, selected, { ...row, id });
                      history.change({
                        [selected[0]]: next[selected[0]],
                        triggers,
                      });
                    }}
                  />
                ) : (
                  editBranches && (
                    <FlowBranchEditor
                      triggers={c.triggers}
                      row={row}
                      path={selected}
                      home={home}
                      lang={lang}
                      recipientLabels={recipientLabels}
                      disabled={!valid}
                      onChange={(value) => replace(selected, value)}
                      onSelect={(path) => select(path, [...trail, selected])}
                      onAppend={(path, kind) =>
                        startAdd(path, kind, [...trail, selected])
                      }
                    />
                  )
                )
              }
              onAdvanced={() => {
                if (!valid) return;
                setSelected(null);
                onAdvanced();
              }}
            />
            {!editBranches && flowGroups(row, selected, lang).length > 0 && (
              <section className="flow-subflow-editor">
                <h3>{t("Stegene inni", "Steps inside")}</h3>
                <p>
                  {t(
                    "Trykk på et kort for å redigere det. Grenene beholder samme rekkefølge.",
                    "Select a card to edit it. Branches keep their original order.",
                  )}
                </p>
                <fieldset disabled={!valid}>
                  {flowGroups(row, selected, lang).map((group) => (
                    <section
                      className={`flow-subflow-group flow-${group.kind}`}
                      key={JSON.stringify(group.path)}
                    >
                      <h4>{group.label}</h4>
                      {(Array.isArray(group.value)
                        ? group.value
                        : [group.value]
                      ).map((item, i) => (
                        <FlowTree
                          triggers={c.triggers}
                          key={i}
                          row={item}
                          path={
                            Array.isArray(group.value)
                              ? [...group.path, i]
                              : group.path
                          }
                          kind={group.kind}
                          home={home}
                          lang={lang}
                          recipientLabels={recipientLabels}
                          onSelect={(path) => {
                            if (valid) select(path, [...trail, selected]);
                          }}
                          onAppend={(path, kind) => {
                            if (valid) {
                              startAdd(path, kind, [...trail, selected]);
                            }
                          }}
                        />
                      ))}
                      {Array.isArray(group.value) && (
                        <button
                          type="button"
                          className="flow-add"
                          onClick={() => {
                            startAdd(group.path, group.kind, [
                              ...trail,
                              selected,
                            ]);
                          }}
                        >
                          <Plus size={16} />
                          {t("Legg til steg her", "Add a step here")}
                        </button>
                      )}
                    </section>
                  ))}
                </fieldset>
              </section>
            )}
            {!valid && (
              <p role="alert" className="quiet-notice">
                {t(
                  "Rett feltet som er markert, eller forkast endringene i dette steget.",
                  "Correct the highlighted field, or discard this step’s changes.",
                )}
              </p>
            )}
            {Array.isArray(parent) && typeof index === "number" && (
              <div className="flow-edit-arrange">
                <span>
                  {t(
                    `Steg ${index + 1} av ${parent.length}`,
                    `Step ${index + 1} of ${parent.length}`,
                  )}
                </span>
                <button
                  type="button"
                  disabled={!valid || index === 0}
                  onClick={() => move(-1)}
                >
                  <ArrowUp size={16} />
                  {t("Flytt opp", "Move up")}
                </button>
                <button
                  type="button"
                  disabled={!valid || index === parent.length - 1}
                  onClick={() => move(1)}
                >
                  <ArrowDown size={16} />
                  {t("Flytt ned", "Move down")}
                </button>
                <button type="button" onClick={() => setRemoving(true)}>
                  <Trash2 size={16} />
                  {t("Fjern steget", "Remove step")}
                </button>
              </div>
            )}
            {removing && (
              <div className="inline-confirm">
                <p>
                  {t(
                    "Fjerne dette steget og eventuelle steg inni det? Endringen tas i bruk når du lagrer automasjonen.",
                    "Remove this step and any steps inside it? The change takes effect when you save the automation.",
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    replace(
                      selected.slice(0, -1),
                      parent.filter((_: any, i: number) => i !== index),
                    );
                    returnToParent();
                  }}
                >
                  {t("Ja, fjern steget", "Yes, remove step")}
                </button>
                <button type="button" onClick={() => setRemoving(false)}>
                  {t("Behold steget", "Keep step")}
                </button>
              </div>
            )}
          </SettingsDialog>
        )}
      </div>
      <details className="flow-settings">
        <summary>
          {t(
            "Beskrivelse og hvordan rutinen kjører",
            "Description and how the routine runs",
          )}
        </summary>
        <label>
          {t("Beskrivelse", "Description")}
          <textarea
            value={c.description || ""}
            onChange={(e) => patch({ description: e.target.value })}
          />
        </label>
        <label>
          {t(
            "Hvis en ny hendelse skjer mens rutinen kjører",
            "If another event occurs while the routine is running",
          )}
          <select
            value={c.mode || "single"}
            onChange={(e) => patch({ mode: e.target.value })}
          >
            <option value="single">
              {t(
                "La det pågående løpet bli ferdig",
                "Let the current run finish",
              )}
            </option>
            <option value="restart">
              {t("Stopp og start på nytt", "Stop and start again")}
            </option>
            <option value="queued">
              {t("Legg neste kjøring i kø", "Queue the next run")}
            </option>
            <option value="parallel">
              {t(
                "Start et nytt løp samtidig",
                "Start another run at the same time",
              )}
            </option>
          </select>
        </label>
        <p className="muted">
          {
            (
              {
                single: t(
                  "Nye hendelser starter ikke et nytt løp mens rutinen kjører.",
                  "New events do not start another run while the routine is running.",
                ),
                restart: t(
                  "Det pågående løpet stoppes og erstattes når kravene er oppfylt.",
                  "The current run is stopped and replaced when conditions are met.",
                ),
                queued: t(
                  "Hver godkjente kjøring venter på sin tur. Rekkefølgen beholdes.",
                  "Each qualifying run waits its turn. Order is preserved.",
                ),
                parallel: t(
                  "Flere kjøringer kan pågå samtidig og påvirke de samme enhetene.",
                  "Multiple runs can run simultaneously and affect the same devices.",
                ),
              } as Record<string, string>
            )[c.mode || "single"]
          }
        </p>
        <button type="button" disabled={testMode} onClick={onAdvanced}>
          {t("Vis hele konfigurasjonen", "Show full configuration")}
        </button>
      </details>
    </div>
  );
}
