import { readPreference, writePreference } from "../preferences";
import { rgbToHex } from "./flowLightColorModel";
import { phoneNodes, phoneOutlet, phoneRoutes } from "./flowPhoneLayout";
import { FlowConnectBar, connectionModes } from "./FlowConnectBar";
import { branchPreview, compactStep } from "./flowBranchPreview";
import type { SimStatus } from "./flowSimulation";
import { FlowStart, FlowNavigator, FlowBranchMenu } from "./FlowCanvasTools";
import { SettingsDialog } from "../home/SettingsDialog";
import { FlowTestPanel, simulationStatus } from "./FlowTestPanel";
import { useFlowSimulation } from "./useFlowSimulation";
import { FlowDeviceLibrary } from "./FlowDeviceLibrary";
import { flowLibraryIcon } from "./flowLibraryIcon";
import { FlowArtwork } from "./FlowArtwork";
import { flowLibrary } from "./flowLibrary";
import { createWireRouter } from "./flowRouting";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  GripHorizontal,
  Search,
  ChevronRight,
  Minus,
  Plus,
  LocateFixed,
  GitBranch,
  Zap,
  Filter,
  Play,
  Grid2X2,
  Cable,
  Rows3,
  Trash2,
  X,
  Link2,
  Palette,
  Scan,
  SlidersHorizontal,
  HelpCircle,
  FlaskConical,
} from "lucide-react";
import type { Home } from "../types";
import { planConnection, type ConnectionMode } from "./flowConnections";
import { canvasModel } from "./flowCanvasModel";
import { readFlowPath, flowGroups, type FlowPath } from "./flowStructure";
import { flowNarrative as flowSummary } from "./flowNarrative";
import { type FlowKind as FlowKey } from "./flowPresentation";
const clampZoom = (value: number) =>
  Math.max(0.2, Math.min(1.4, Math.round(value * 100) / 100));
export function FlowCanvas({
  config,
  home,
  lang,
  recipientLabels,
  onSelect,
  onAdd,
  onAddRow,
  canAdd = true,
  onRemove,
  onConnect,
  historyRevision = 0,
  selected,
  testMode = false,
}: {
  config: Record<string, any>;
  home: Home;
  lang: string;
  recipientLabels?: ReadonlyMap<string, string>;
  onSelect: (p: FlowPath) => void;
  onAdd: (k: FlowKey, preset?: string) => void;
  canAdd?: boolean;
  onAddRow: (k: FlowKey, row: Record<string, any>) => void;
  onRemove: (p: FlowPath) => void;
  historyRevision?: number;
  onConnect: (patch: Record<string, any>) => void;
  selected: FlowPath | null;
  testMode?: boolean;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const simulation = useFlowSimulation(config, home, lang, testMode);
  const [current, setCurrent] = useState<string | null>(null);
  const selectCard = useCallback(
    (path: FlowPath) => {
      if (testMode) return simulation.seekNode(path);
      setCurrent(JSON.stringify(path));
      onSelect(path);
    },
    [testMode, simulation.seekNode, onSelect],
  );
  const libraryId = useId();
  const [showBranches, setShowBranches] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [deleting, setDeleting] = useState<FlowPath | null>(null);
  const [showOptions, setShowOptions] = useState(false);
  const options = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!showOptions) return;
    const close = (event: PointerEvent) => {
      if (!options.current?.contains(event.target as Node))
        setShowOptions(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [showOptions]);
  const graphDefinition = useMemo(
    () => canvasModel(config, lang),
    [config, lang],
  );
  // Editing a temperature or name changes card content, not routing geometry.
  const graphKey = useMemo(
    () => JSON.stringify(graphDefinition),
    [graphDefinition],
  );
  const graph = useMemo(() => graphDefinition, [graphKey]);
  const paletteDrag = useRef<{
    kind: FlowKey;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    kind: FlowKey;
    x: number;
    y: number;
  } | null>(null);
  const skipPaletteClick = useRef(false);
  function paletteLabel(k: FlowKey) {
    return k === "triggers"
      ? t("Når dette skjer", "When this happens")
      : k === "conditions"
        ? t("Og dette stemmer", "And this is true")
        : t("Så gjør dette", "Then do this");
  }
  const [zoom, setZoom] = useState(1),
    [positions, setPositions] = useState<
      Record<string, { x: number; y: number }>
    >({});
  const [libraryTab, setLibraryTab] = useState<"presets" | "devices">(
    "presets",
  );
  const [librarySearch, setLibrarySearch] = useState("");
  const [libraryKind, setLibraryKind] = useState<FlowKey | "all">("all");
  const searchField = useRef<HTMLInputElement>(null);
  function openLibrary(kind: FlowKey | "all") {
    cancelConnection();
    setLibrarySearch("");
    setLibraryKind(kind);
    setLibraryTab("presets");
    setShowLibrary(true);
    setShowOptions(false);
    if (matchMedia("(pointer: fine)").matches)
      requestAnimationFrame(() => searchField.current?.focus());
  }
  function closeLibrary() {
    setShowLibrary(false);
    addButton.current?.focus();
  }
  const libraryItems = useMemo(
    () =>
      !showLibrary || libraryTab !== "presets"
        ? []
        : (["triggers", "conditions", "actions"] as FlowKey[])
            .filter((k) => libraryKind === "all" || libraryKind === k)
            .flatMap((k) => [
              {
                k,
                preset: undefined as string | undefined,
                label: paletteLabel(k),
                hint: "",
                Icon: flowLibraryIcon(k),
              },
              ...flowLibrary(k, lang)
                .filter(
                  (item) => item.id !== "trigger" || config.triggers.length,
                )
                .map((item) => ({
                  k,
                  preset: item.id,
                  label: item.title,
                  hint: item.hint,
                  Icon: flowLibraryIcon(k, item.id),
                })),
            ])
            .filter(
              (item) =>
                (!item.preset && !librarySearch.trim()) ||
                `${item.label} ${item.hint}`
                  .toLowerCase()
                  .includes(librarySearch.trim().toLowerCase()),
            ),
    [
      lang,
      librarySearch,
      libraryKind,
      showLibrary,
      libraryTab,
      config.triggers.length,
    ],
  );
  const [phone, setPhone] = useState(
    () => matchMedia("(max-width: 720px)").matches,
  );
  const [phoneView, setPhoneView] = useState(() =>
    readPreference("smarti-flow-phone", "stack", ["stack", "free"]),
  );
  useEffect(() => {
    const media = matchMedia("(max-width: 720px)");
    const update = () => setPhone(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const stacked = phone && phoneView === "stack";
  const manyStarts = config.triggers.length > 1;
  const [showGrid, setShowGrid] = useState(true);
  const [showLines, setShowLines] = useState(true);
  const [palette, setPalette] = useState(() =>
    readPreference("smarti-flow-colors", "rgb", ["rgb", "vivid", "calm"]),
  );
  const [connectionMode, setConnectionMode] =
    useState<ConnectionMode>("sequence");
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [linkTarget, setLinkTarget] = useState<string | null>(null);
  const [linkPoint, setLinkPoint] = useState<{
    from: string;
    x: number;
    y: number;
  } | null>(null);
  const [connectionMessage, setConnectionMessage] = useState("");
  const wireDrag = useRef<{ x: number; y: number; moved: boolean } | null>(
    null,
  );
  const ignorePortClick = useRef(false);
  const plane = useRef<HTMLDivElement>(null);
  const modesFor = (id: string) => {
    const node = graph.nodes.find((n) => n.id === id);
    return node?.path
      ? connectionModes(node, readFlowPath(config, node.path), config)
      : [];
  };
  function beginConnection(id: string, to?: string) {
    const choices = modesFor(id);
    const mode =
      choices.find((m) =>
        to
          ? planConnection(config, id, to, m, lang, graph).ok
          : graph.nodes.some(
              (n) => planConnection(config, id, n.id, m, lang, graph).ok,
            ),
      ) || "sequence";
    setConnectionMode(mode);
    setShowLines(true);
    setShowOptions(false);
    if (matchMedia("(max-width: 820px)").matches) setShowLibrary(false);
    setLinkFrom(id);
    setLinkTarget(to ?? null);
    setConnectionMessage("");
  }
  const pending = useMemo(
    () =>
      linkFrom && linkTarget
        ? planConnection(
            config,
            linkFrom,
            linkTarget,
            connectionMode,
            lang,
            graph,
          )
        : null,
    [config, linkFrom, linkTarget, connectionMode, lang, graph],
  );
  const connectableIds = useMemo(
    () =>
      new Set(
        linkFrom
          ? graph.nodes
              .filter(
                (n) =>
                  planConnection(
                    config,
                    linkFrom,
                    n.id,
                    connectionMode,
                    lang,
                    graph,
                  ).ok,
              )
              .map((n) => n.id)
          : [],
      ),
    [graph, config, linkFrom, connectionMode, lang],
  );
  function selectTarget(id: string) {
    if (!linkFrom) {
      setConnectionMessage(
        t(
          "Velg først utgangen på kortet du vil koble fra.",
          "First choose the output of the source card.",
        ),
      );
      return;
    }
    setLinkTarget(id);
    setLinkPoint(null);
    setConnectionMessage("");
  }
  function confirmConnection() {
    if (!pending?.ok) return;
    const next = { ...config, ...pending.patch };
    // A grouped block is taller than either source. Reflow the workspace
    // instead of leaving the target hidden under a new branch.
    const nextPositions: Record<string, { x: number; y: number }> = {};
    const nextNodes = canvasModel(next, lang).nodes;
    if (
      connectionMode === "sequence" &&
      !stacked &&
      Object.keys(positions).length
    ) {
      for (const n of nextNodes) {
        const row = n.path && readFlowPath(next, n.path);
        const old = nodes.find(
          (prev) => prev.path && readFlowPath(config, prev.path) === row,
        );
        if (old) nextPositions[n.id] = { x: old.x, y: old.y };
      }
    }
    const movedCard =
      linkTarget && graph.nodes.find((n) => n.id === linkTarget)?.path;
    const updated = nextNodes.find((n) => {
      if (!n.path || n.kind === "triggers") return false;
      const row = readFlowPath(next, n.path);
      if (connectionMode === "sequence" && movedCard)
        return row === readFlowPath(config, movedCard);
      return !config[n.kind].includes(row);
    });
    const target = updated?.id;
    if (target) {
      pendingJump.current = target;
      setCurrent(target);
    }
    setPositions(nextPositions);
    onConnect(pending.patch);
    cancelConnection();
    setConnectionMessage(
      t(
        "Koblet i utkastet. Lagre for å ta i bruk endringen.",
        "Connected in draft. Save to apply the change.",
      ),
    );
  }
  function cancelConnection() {
    setLinkFrom(null);
    setLinkTarget(null);
    setLinkPoint(null);
    wireDrag.current = null;
    setConnectionMessage("");
  }
  function nodeName(id: string) {
    const n = graph.nodes.find((n) => n.id === id);
    if (!n?.path) return n?.label || t("Start", "Start");
    const row = readFlowPath(config, n.path);
    return (
      row?.alias ||
      flowSummary(row, n.kind as FlowKey, home, lang, recipientLabels).title
    );
  }
  const suppressClick = useRef(false);
  const pan = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const zoomAnchor = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  // Anchor the point between both fingers in canvas coordinates. Otherwise
  // a small zoom near an edge pushes the card being read off the screen.
  const pinch = useRef<{
    distance: number;
    scale: number;
    x: number;
    y: number;
  } | null>(null);
  function zoomTo(value: number) {
    const el = viewport.current;
    const next = clampZoom(value);
    if (!el || next === zoom) return;
    zoomAnchor.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / zoom,
      y: (el.scrollTop + el.clientHeight / 2) / zoom,
      left: el.clientWidth / 2,
      top: el.clientHeight / 2,
    };
    setZoom(next);
  }
  useLayoutEffect(() => {
    const point = zoomAnchor.current;
    if (!point || !viewport.current) return;
    viewport.current.scrollLeft = point.x * zoom - point.left;
    viewport.current.scrollTop = point.y * zoom - point.top;
    zoomAnchor.current = null;
  }, [zoom]);
  const drag = useRef<{
    id: string;
    x: number;
    y: number;
    startX: number;
    startY: number;
  } | null>(null);
  const [heights, setHeights] = useState<Record<string, number>>({});
  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      setHeights((old) => {
        const next = { ...old };
        let changed = false;
        for (const entry of entries) {
          const el = entry.target as HTMLElement,
            id = el.dataset.nodeId!;
          if (next[id] !== el.offsetHeight) {
            next[id] = el.offsetHeight;
            changed = true;
          }
        }
        return changed ? next : old;
      });
    });
    plane.current
      ?.querySelectorAll<HTMLElement>(".canvas-node")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [graph]);
  useEffect(() => {
    if (testMode) {
      setShowLibrary(false);
      setShowOptions(false);
      cancelConnection();
    }
  }, [testMode]);
  // Give short flows a centred starting point. Long flows stay readable
  // and can be traversed one card at a time instead of shrinking to fit.
  const [space, setSpace] = useState({ width: 0, height: 0, scale: 1 });
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const span = Math.max(0, ...graph.nodes.map((n) => n.x + 290));
    const scale =
      el.clientWidth >= 800 &&
      span > el.clientWidth &&
      el.clientWidth / span >= 0.8
        ? Math.floor((el.clientWidth / span) * 100) / 100
        : 1;
    setZoom(scale);
    const measure = () =>
      setSpace({ width: el.clientWidth, height: el.clientHeight, scale });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const nodes = useMemo(() => {
    if (stacked) return phoneNodes(graph.nodes, heights, space.width || 390);
    const start = graph.nodes[0]?.x ?? 30;
    const end = Math.max(0, ...graph.nodes.map((n) => n.x + 260));
    const triggerY = new Map<string, number>();
    let stackHeight = 0;
    for (const node of graph.nodes) {
      if (node.kind !== "triggers") continue;
      if (stackHeight) stackHeight += 36;
      triggerY.set(node.id, stackHeight);
      stackHeight += heights[node.id] ?? 134;
    }
    const centre = Math.max(
      28 + Math.max(stackHeight, 134) / 2,
      space.height / space.scale / 2,
    );
    const xOffset =
      Math.max(26, (space.width / space.scale - (end - start)) / 2) - start;
    return graph.nodes.map((n) => ({
      ...n,
      width: 260,
      height: heights[n.id] || 150,
      ...(positions[n.id] ?? {
        x: Math.round(n.x + xOffset),
        y: Math.round(
          n.kind === "triggers"
            ? centre - stackHeight / 2 + triggerY.get(n.id)!
            : centre - (heights[n.id] ?? 134) / 2,
        ),
      }),
    }));
  }, [graph, heights, positions, space, stacked]);
  const boxes = nodes;
  const followedEvent = simulation.result?.events[simulation.cursor - 1];
  const followedNode =
    simulation.frame.activeNode ||
    (followedEvent ? JSON.stringify(followedEvent.path.slice(0, 2)) : null);
  useEffect(() => {
    if (!testMode || !simulation.follow || !followedNode || !viewport.current)
      return;
    const node = boxes.find((b) => b.id === followedNode),
      el = viewport.current;
    if (!node) return;
    const left = node.x * zoom,
      top = node.y * zoom,
      right = (node.x + node.width) * zoom,
      bottom = (node.y + node.height) * zoom;
    if (
      left < el.scrollLeft + 16 ||
      right > el.scrollLeft + el.clientWidth - 16 ||
      top < el.scrollTop + 16 ||
      bottom > el.scrollTop + el.clientHeight - 16
    )
      el.scrollTo({
        left: Math.max(0, (left + right - el.clientWidth) / 2),
        top: Math.max(0, (top + bottom - el.clientHeight) / 2),
        behavior:
          matchMedia("(prefers-reduced-motion: reduce)").matches ||
          simulation.speed > 1
            ? "instant"
            : "smooth",
      });
  }, [
    testMode,
    simulation.follow,
    followedNode,
    simulation.speed,
    zoom,
    boxes,
  ]);
  const routeScene = useMemo(() => createWireRouter(), []);
  const routes = useMemo(() => {
    const routed = stacked
      ? phoneRoutes(boxes, graph.edges, manyStarts)
      : routeScene(boxes, graph.edges);
    const kinds = new Map(boxes.map((n) => [n.id, n.kind]));
    return graph.edges.map((edge, i) => ({
      edge,
      ...routed[i],
      kind: kinds.get(edge.from),
    }));
  }, [graph, boxes, routeScene, stacked, manyStarts]);
  const drawnRoutes =
    stacked && testMode && manyStarts
      ? [...routes].sort(
          (a, b) =>
            Number(simulation.frame.visited.has(a.edge.from)) -
            Number(simulation.frame.visited.has(b.edge.from)),
        )
      : routes;
  const presentations = useMemo(
    () =>
      new Map(
        graph.nodes.map((n) => {
          const row = n.path ? readFlowPath(config, n.path) : null;
          return [
            n.id,
            {
              row,
              summary:
                n.kind === "gate"
                  ? { title: n.label!, detail: "" }
                  : flowSummary(
                      row,
                      n.kind as FlowKey,
                      home,
                      lang,
                      recipientLabels,
                      config.triggers,
                    ),
              preview: n.path
                ? branchPreview(
                    row,
                    n.path,
                    config.triggers,
                    home,
                    lang,
                    recipientLabels,
                  )
                : [],
              branches: n.path ? flowGroups(row, n.path, lang) : [],
            },
          ];
        }),
      ),
    [graph, config, home, lang, recipientLabels],
  );
  const width = stacked
      ? space.width
      : Math.max(
          1800,
          ...nodes.map((n) => n.x + Math.max(340, space.width / 2 + 130)),
        ),
    height = Math.max(
      stacked ? space.height : 1100,
      ...boxes.map((n) => n.y + n.height + (stacked ? 32 : 70)),
    );
  const lastLayout = useRef(stacked);
  useLayoutEffect(() => {
    if (lastLayout.current === stacked) return;
    lastLayout.current = stacked;
    setZoom(1);
    zoomAnchor.current = null;
    viewport.current?.scrollTo(0, 0);
  }, [stacked]);
  function jump(index: number) {
    const node = boxes[index],
      el = viewport.current;
    if (!node || !el) return;
    const scale = Math.max(
      zoom,
      Math.min(1, (el.clientWidth - 38) / node.width),
    );
    setCurrent(node.id);
    const point = {
      x: node.x + node.width / 2,
      y: node.y + node.height / 2,
      left: el.clientWidth / 2,
      top: el.clientHeight / 2,
    };
    if (scale !== zoom) {
      zoomAnchor.current = point;
      setZoom(scale);
    } else {
      el.scrollTo({
        left: point.x * scale - point.left,
        top: point.y * scale - point.top,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    }
  }
  const lastCount = useRef(graph.nodes.length);
  const pendingJump = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (graph.nodes.length < lastCount.current && !pendingJump.current)
      setCurrent(null);
    if (graph.nodes.length > lastCount.current && selected) {
      pendingJump.current = JSON.stringify(selected.slice(0, 2));
      setCurrent(pendingJump.current);
    }
    if (!selected && pendingJump.current) {
      const node = boxes.find((n) => n.id === pendingJump.current);
      const el = viewport.current;
      pendingJump.current = null;
      if (
        node &&
        el &&
        (stacked || !positions[node.id]) &&
        (node.x * zoom < el.scrollLeft ||
          (node.x + node.width) * zoom > el.scrollLeft + el.clientWidth ||
          node.y * zoom < el.scrollTop ||
          (node.y + node.height) * zoom > el.scrollTop + el.clientHeight)
      ) {
        el.scrollTo(
          (node.x + node.width / 2) * zoom - el.clientWidth / 2,
          (node.y + node.height / 2) * zoom - el.clientHeight / 2,
        );
      }
    }
    if (!graph.nodes.length) {
      viewport.current?.scrollTo(0, 0);
      setCurrent(null);
    }
    lastCount.current = graph.nodes.length;
  }, [graph, selected, boxes, zoom, positions, stacked]);
  const lastHistory = useRef(historyRevision);
  useLayoutEffect(() => {
    if (historyRevision === lastHistory.current) return;
    lastHistory.current = historyRevision;
    setPositions({});
    setCurrent(null);
    cancelConnection();
    viewport.current?.scrollTo(0, 0);
    setZoom(space.scale);
  }, [historyRevision, space.scale]);
  function move(id: string, x: number, y: number) {
    const next = {
      x: Math.max(10, Math.round(x / 10) * 10),
      y: Math.max(20, Math.round(y / 10) * 10),
    };
    setPositions((old) =>
      old[id]?.x === next.x && old[id]?.y === next.y
        ? old
        : { ...old, [id]: next },
    );
  }
  const moveFrame = useRef<number | null>(null);
  const pendingMove = useRef<{ id: string; x: number; y: number } | null>(null);
  function flushMove() {
    if (moveFrame.current !== null) cancelAnimationFrame(moveFrame.current);
    moveFrame.current = null;
    const next = pendingMove.current;
    pendingMove.current = null;
    if (next) move(next.id, next.x, next.y);
  }
  function scheduleMove(id: string, x: number, y: number) {
    pendingMove.current = { id, x, y };
    if (moveFrame.current === null)
      moveFrame.current = requestAnimationFrame(flushMove);
  }
  useEffect(
    () => () => {
      if (moveFrame.current !== null) cancelAnimationFrame(moveFrame.current);
    },
    [],
  );
  useEffect(() => {
    const release = () => {
      flushMove();
      drag.current = null;
      pan.current = null;
      paletteDrag.current = null;
      setDragPreview(null);
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("blur", release);
    };
  }, []);
  function fitFlow() {
    const el = viewport.current;
    if (!el || !boxes.length) return;
    const left = Math.min(...boxes.map((n) => n.x)) - 32;
    const top = Math.min(...boxes.map((n) => n.y)) - 40;
    const right = Math.max(...boxes.map((n) => n.x + n.width)) + 32;
    const bottom = Math.max(...boxes.map((n) => n.y + n.height)) + 40;
    const anchor = {
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      left: el.clientWidth / 2,
      top: el.clientHeight / 2,
    };
    const next = Math.max(
      0.2,
      Math.min(
        1,
        el.clientWidth / (right - left),
        el.clientHeight / (bottom - top),
      ),
    );
    if (next === zoom) {
      el.scrollLeft = anchor.x * zoom - anchor.left;
      el.scrollTop = anchor.y * zoom - anchor.top;
    } else {
      zoomAnchor.current = anchor;
      setZoom(next);
    }
  }
  return (
    <section
      className={`flow-workspace flow-studio palette-${palette}${showLibrary ? " library-open" : ""}${linkFrom ? " is-linking" : ""}${testMode ? " testing" : ""}${testMode && simulation.playing ? " test-playing" : ""}`}
      data-phone-stack={stacked || undefined}
      data-test-mode={testMode ? "true" : undefined}
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !(e.target as HTMLElement).closest("dialog")
        ) {
          if (testMode) simulation.pause();
          paletteDrag.current = null;
          setDragPreview(null);
          skipPaletteClick.current = false;
          if (!showOptions && !linkFrom && showLibrary) closeLibrary();
          cancelConnection();
          if (showOptions) options.current?.querySelector("button")?.focus();
          setShowOptions(false);
          e.stopPropagation();
        }
      }}
      aria-label={t("Arbeidsflate for automasjon", "Automation canvas")}
    >
      {showBranches && (
        <FlowBranchMenu
          lang={lang}
          close={() => setShowBranches(false)}
          add={(kind, type) => {
            setShowBranches(false);
            setShowLibrary(false);
            onAdd(kind, type);
          }}
        />
      )}
      {deleting && (
        <SettingsDialog
          title={t("Fjern kort?", "Remove card?")}
          lang={lang}
          phoneSafeArea
          compact
          presentation="flow-step"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button type="button" onClick={() => setDeleting(null)}>
                {t("Avbryt", "Cancel")}
              </button>
              <button
                type="button"
                className="primary compact"
                onClick={() => {
                  cancelConnection();
                  setCurrent(null);
                  setPositions({});
                  onRemove(deleting);
                  setDeleting(null);
                }}
              >
                <Trash2 size={16} />
                {t("Fjern kort", "Remove card")}
              </button>
            </>
          }
        >
          <strong>{nodeName(JSON.stringify(deleting))}</strong>
          <p>
            {t(
              "Kortet og eventuelle steg inni det fjernes fra utkastet. Du kan angre før du lagrer.",
              "The card and any steps inside it will be removed from the draft. You can undo this before saving.",
            )}
          </p>
        </SettingsDialog>
      )}
      {dragPreview && (
        <div
          className="canvas-new-card-preview"
          style={{ left: dragPreview.x + 16, top: dragPreview.y + 16 }}
          aria-hidden="true"
        >
          <Plus size={18} />
          {paletteLabel(dragPreview.kind)}
        </div>
      )}
      <div className="canvas-add" id={libraryId} hidden={!showLibrary}>
        <div className="studio-library-heading">
          <strong className="canvas-library-heading">
            {t("Byggesteiner", "Building blocks")}
          </strong>
          <button
            type="button"
            aria-label={t("Lukk kortbibliotek", "Close card library")}
            onClick={closeLibrary}
          >
            <X size={17} />
          </button>
        </div>
        <div
          className="canvas-library-filter"
          role="group"
          aria-label={t("Bibliotek", "Library")}
        >
          <button
            type="button"
            aria-pressed={libraryTab === "presets"}
            onClick={() => setLibraryTab("presets")}
          >
            {t("Forslag", "Suggestions")}
          </button>
          <button
            type="button"
            aria-pressed={libraryTab === "devices"}
            onClick={() => setLibraryTab("devices")}
          >
            {t("Enheter", "Devices")}
          </button>
        </div>
        {showLibrary &&
          (libraryTab === "devices" ? (
            <FlowDeviceLibrary
              disabled={!canAdd}
              home={home}
              lang={lang}
              canDrop={(x, y) => {
                const r = viewport.current?.getBoundingClientRect();
                return (
                  !!r &&
                  x >= r.left &&
                  x <= r.right &&
                  y >= r.top &&
                  y <= r.bottom
                );
              }}
              onCreate={(kind, row, point) => {
                const r = (
                  nodes.length ? plane : viewport
                ).current?.getBoundingClientRect();
                if (point && r)
                  move(
                    JSON.stringify([kind, (config[kind] || []).length]),
                    (point.x - r.left) / zoom,
                    (point.y - r.top) / zoom,
                  );
                onAddRow(kind, row);
              }}
            />
          ) : (
            <>
              <div className="flow-search">
                <Search size={17} aria-hidden="true" />
                <input
                  ref={searchField}
                  className="canvas-library-search"
                  aria-label={t("Søk i byggesteiner", "Search building blocks")}
                  placeholder={t(
                    "Søk etter lys, bevegelse …",
                    "Search lights, motion …",
                  )}
                  value={librarySearch}
                  onChange={(e) => setLibrarySearch(e.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    const first = libraryItems.find((item) => item.preset);
                    if (first && librarySearch.trim() && canAdd)
                      onAdd(first.k, first.preset);
                  }}
                />
                {librarySearch && (
                  <button
                    type="button"
                    aria-label={t("Tøm søk", "Clear search")}
                    onClick={() => {
                      setLibrarySearch("");
                      searchField.current?.focus();
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <div
                className="canvas-library-filter"
                role="group"
                aria-label={t("Type byggestein", "Building block type")}
              >
                {(["all", "triggers", "conditions", "actions"] as const).map(
                  (k) => (
                    <button
                      type="button"
                      key={k}
                      aria-pressed={libraryKind === k}
                      onClick={() => setLibraryKind(k)}
                    >
                      {k === "all"
                        ? t("Alle", "All")
                        : k === "triggers"
                          ? t("Når", "When")
                          : k === "conditions"
                            ? t("Og", "And")
                            : t("Så", "Then")}
                    </button>
                  ),
                )}
              </div>
              <div className="canvas-library-list">
                {libraryItems.map(({ k, preset, label, hint, Icon }) => (
                  <button
                    type="button"
                    key={k + (preset || "")}
                    className={`canvas-palette-card library-${k} ${preset ? "is-preset" : "is-category"}`}
                    draggable={false}
                    aria-label={
                      preset
                        ? label
                        : k === "triggers"
                          ? t("Legg til hendelse", "Add event")
                          : k === "conditions"
                            ? t("Legg til krav", "Add requirement")
                            : t("Legg til handling", "Add action")
                    }
                    title={
                      hint ||
                      t(
                        "Dra til lerretet, eller trykk for å velge kort",
                        "Drag onto the canvas, or click to choose a card",
                      )
                    }
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      skipPaletteClick.current = false;
                      paletteDrag.current = {
                        kind: k,
                        x: e.clientX,
                        y: e.clientY,
                        moved: false,
                      };
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerMove={(e) => {
                      const d = paletteDrag.current;
                      if (!d) return;
                      if (!(e.buttons & 1)) {
                        paletteDrag.current = null;
                        setDragPreview(null);
                        return;
                      }
                      if (
                        !d.moved &&
                        Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8
                      )
                        return;
                      d.moved = true;
                      skipPaletteClick.current = true;
                      setDragPreview({ kind: k, x: e.clientX, y: e.clientY });
                    }}
                    onPointerUp={(e) => {
                      const d = paletteDrag.current;
                      paletteDrag.current = null;
                      setDragPreview(null);
                      if (!d?.moved) return;
                      const bounds = viewport.current?.getBoundingClientRect(),
                        canvas = (
                          nodes.length ? plane : viewport
                        ).current?.getBoundingClientRect();
                      if (
                        bounds &&
                        canvas &&
                        e.clientX >= bounds.left &&
                        e.clientX <= bounds.right &&
                        e.clientY >= bounds.top &&
                        e.clientY <= bounds.bottom
                      ) {
                        if (stacked) setPhoneView("free");
                        move(
                          JSON.stringify([k, (config[k] || []).length]),
                          (e.clientX - canvas.left) / zoom,
                          (e.clientY - canvas.top) / zoom,
                        );
                        onAdd(k, preset);
                      }
                    }}
                    onPointerCancel={() => {
                      paletteDrag.current = null;
                      setDragPreview(null);
                      skipPaletteClick.current = true;
                    }}
                    onLostPointerCapture={() => {
                      paletteDrag.current = null;
                      setDragPreview(null);
                    }}
                    onClick={() => {
                      if (skipPaletteClick.current) {
                        skipPaletteClick.current = false;
                        return;
                      }
                      onAdd(k, preset);
                    }}
                  >
                    <Icon size={20} aria-hidden="true" />
                    <span>
                      {label}
                      {preset && librarySearch.trim() && hint && (
                        <small>{hint}</small>
                      )}
                    </span>
                    {!preset && <ChevronRight size={16} aria-hidden="true" />}
                  </button>
                ))}
                {!libraryItems.some((item) => item.preset) && (
                  <p className="muted">
                    {t(
                      "Ingen forslag passer søket.",
                      "No suggestions match your search.",
                    )}
                  </p>
                )}
              </div>
            </>
          ))}
      </div>

      {testMode && (
        <FlowTestPanel
          sim={simulation}
          lang={lang}
          recipientLabels={recipientLabels}
        />
      )}
      <div className="canvas-toolbar">
        {testMode ? (
          <span className="canvas-test-label">
            <FlaskConical size={18} />
            {t(
              "Virtuell test · ingen enhetskommandoer",
              "Virtual test · no device commands",
            )}
          </span>
        ) : (
          <button
            type="button"
            className="studio-add-button"
            ref={addButton}
            aria-expanded={showLibrary}
            aria-controls={libraryId}
            aria-label={t("Legg til kort", "Add card")}
            onClick={() => (showLibrary ? closeLibrary() : openLibrary("all"))}
          >
            <Plus size={18} />
            <span>{t("Legg til kort", "Add card")}</span>
            <span className="flow-short-label">{t("Kort", "Cards")}</span>
          </button>
        )}
        {!testMode && (
          <div
            className="canvas-legend"
            role="group"
            aria-label={t("Legg til etter type", "Add by type")}
          >
            {(["triggers", "conditions", "actions"] as const).map(
              (key, index) => {
                const Icon = [Zap, Filter, Play][index];
                const label = [
                  t("Når", "When"),
                  t("Og", "And"),
                  t("Så", "Then"),
                ][index];
                return (
                  <button
                    type="button"
                    key={key}
                    className={"library-" + key}
                    onClick={() => openLibrary(key)}
                    title={paletteLabel(key)}
                    aria-pressed={
                      showLibrary &&
                      libraryTab === "presets" &&
                      libraryKind === key
                    }
                    aria-label={t("Vis kort for ", "Show cards for ") + label}
                  >
                    <Icon size={16} />
                    {label}
                    <b>{config[key].length}</b>
                  </button>
                );
              },
            )}
          </div>
        )}
        <div className="canvas-tools" hidden={!nodes.length && !testMode}>
          <button
            type="button"
            title={t("Vis hele flyten", "Fit flow")}
            aria-label={t("Vis hele flyten", "Fit flow")}
            onClick={fitFlow}
          >
            <Scan size={17} />
            <span>{t("Vis hele flyten", "Fit flow")}</span>
          </button>
          <button
            type="button"
            aria-label={t("Zoom ut", "Zoom out")}
            disabled={zoom <= 0.2}
            onClick={() => zoomTo(zoom - 0.1)}
          >
            <Minus size={17} />
          </button>
          <button
            type="button"
            className="studio-zoom-reset"
            aria-label={t("Tilbakestill zoom til 100 %", "Reset zoom to 100 %")}
            onClick={() => zoomTo(1)}
          >
            <output>{Math.round(zoom * 100)}%</output>
          </button>
          <button
            type="button"
            aria-label={t("Zoom inn", "Zoom in")}
            disabled={zoom >= 1.4}
            onClick={() => zoomTo(zoom + 0.1)}
          >
            <Plus size={17} />
          </button>
          <button
            type="button"
            className="studio-arrange"
            title={t("Rydd opp", "Arrange")}
            aria-label={t("Rydd opp", "Arrange")}
            disabled={testMode}
            onClick={() => {
              setPositions({});
              zoomAnchor.current = null;
              setCurrent(null);
              setZoom(space.scale);
              viewport.current?.scrollTo({ top: 0, left: 0 });
            }}
          >
            <LocateFixed size={17} />
            <span>{t("Rydd opp", "Arrange")}</span>
          </button>
          <div className="studio-options" ref={options}>
            <button
              type="button"
              aria-label={t("Visningsvalg", "View options")}
              title={t("Visningsvalg", "View options")}
              aria-expanded={showOptions}
              onClick={() => setShowOptions((v) => !v)}
            >
              <SlidersHorizontal size={18} />
            </button>
            {showOptions && (
              <div
                className="studio-options-panel"
                role="group"
                aria-label={t("Visningsvalg", "View options")}
              >
                <strong>{t("Arbeidsflaten", "Canvas")}</strong>
                {phone && (
                  <button
                    type="button"
                    aria-pressed={stacked}
                    aria-label={t("Loddrett flyt", "Vertical flow")}
                    onClick={() => {
                      const view = stacked ? "free" : "stack";
                      setPhoneView(view);
                      writePreference("smarti-flow-phone", view);
                      setShowOptions(false);
                    }}
                  >
                    <Rows3 size={17} />
                    {t("Loddrett flyt", "Vertical flow")}
                    <span>{stacked ? t("På", "On") : t("Av", "Off")}</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={showGrid}
                  aria-label={t("Rutenett", "Grid")}
                  onClick={() => setShowGrid((v) => !v)}
                >
                  <Grid2X2 size={17} />
                  {t("Rutenett", "Grid")}
                  <span>{showGrid ? t("På", "On") : t("Av", "Off")}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={showLines}
                  aria-label={t("Linjer", "Lines")}
                  onClick={() => {
                    setShowLines((v) => !v);
                    cancelConnection();
                  }}
                >
                  <Cable size={17} />
                  {t("Linjer", "Lines")}
                  <span>{showLines ? t("På", "On") : t("Av", "Off")}</span>
                </button>
                <label>
                  <Palette size={17} />
                  <span>{t("Farger", "Colors")}</span>
                  <select
                    aria-label={t("Farger", "Colors")}
                    value={palette}
                    onChange={(e) => {
                      setPalette(e.target.value);
                      writePreference("smarti-flow-colors", e.target.value);
                    }}
                  >
                    <option value="rgb">{t("RGB-lys", "RGB glow")}</option>
                    <option value="vivid">{t("Tydelige", "Vivid")}</option>
                    <option value="calm">{t("Rolige", "Calm")}</option>
                  </select>
                </label>
              </div>
            )}
          </div>
        </div>
      </div>
      <FlowConnectBar
        lang={lang}
        nodes={graph.nodes}
        from={linkFrom}
        target={linkTarget}
        modes={linkFrom ? modesFor(linkFrom) : []}
        mode={connectionMode}
        pending={pending}
        message={connectionMessage}
        targets={connectableIds}
        title={(id) => {
          const card = presentations.get(id);
          if (!card) return nodeName(id);
          if (card.preview.length) {
            if (card.row?.alias) return card.row.alias;
            if (card.row?.if) return t("Hvis ", "If ") + card.preview[0].title;
            return card.summary.title + " · " + card.preview.length;
          }
          return compactStep(card.row, card.summary);
        }}
        onFrom={beginConnection}
        onTarget={selectTarget}
        onMode={(mode) => {
          setConnectionMode(mode);
          // Keep both endpoints when comparing valid choices.
          if (
            linkFrom &&
            linkTarget &&
            !planConnection(config, linkFrom, linkTarget, mode, lang, graph).ok
          )
            setLinkTarget(null);
          setConnectionMessage("");
        }}
        onConfirm={confirmConnection}
        onCancel={cancelConnection}
      />
      <div
        className={
          "canvas-viewport" +
          (showGrid ? "" : " no-grid") +
          (dragPreview ? " is-drop-target" : "")
        }
        ref={viewport}
        onTouchStart={(event) => {
          if (!nodes.length || event.touches.length !== 2) return;
          pan.current = null;
          drag.current = null;
          if (wireDrag.current) cancelConnection();
          const a = event.touches[0],
            b = event.touches[1];
          const el = event.currentTarget;
          const bounds = el.getBoundingClientRect();
          pinch.current = {
            distance: Math.max(
              1,
              Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
            ),
            scale: zoom,
            x:
              (el.scrollLeft + (a.clientX + b.clientX) / 2 - bounds.left) /
              zoom,
            y: (el.scrollTop + (a.clientY + b.clientY) / 2 - bounds.top) / zoom,
          };
        }}
        onTouchMove={(event) => {
          const start = pinch.current;
          if (!start || event.touches.length !== 2) return;
          const a = event.touches[0],
            b = event.touches[1];
          const ratio =
            Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) /
            start.distance;
          const next = clampZoom(start.scale * ratio);
          if (next === zoom) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          zoomAnchor.current = {
            x: start.x,
            y: start.y,
            left: (a.clientX + b.clientX) / 2 - bounds.left,
            top: (a.clientY + b.clientY) / 2 - bounds.top,
          };
          setZoom(next);
        }}
        onTouchEnd={() => {
          pinch.current = null;
        }}
        onTouchCancel={() => {
          pinch.current = null;
        }}
        onPointerDown={(e) => {
          if (stacked && e.pointerType === "touch") return;
          if (
            e.button !== 0 ||
            (e.target as HTMLElement).closest(
              ".canvas-node, button, a, summary",
            )
          )
            return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pan.current = {
            x: e.clientX,
            y: e.clientY,
            left: e.currentTarget.scrollLeft,
            top: e.currentTarget.scrollTop,
          };
        }}
        onPointerMove={(e) => {
          if (!pan.current) return;
          e.currentTarget.scrollLeft =
            pan.current.left - (e.clientX - pan.current.x);
          e.currentTarget.scrollTop =
            pan.current.top - (e.clientY - pan.current.y);
        }}
        onPointerUp={() => {
          pan.current = null;
        }}
        onPointerCancel={() => {
          pan.current = null;
        }}
        onLostPointerCapture={() => {
          pan.current = null;
        }}
        tabIndex={0}
        aria-label={t("Rullbar flyt", "Scrollable flow")}
      >
        {!nodes.length && !testMode && (
          <FlowStart lang={lang} disabled={!canAdd} onAdd={onAdd} />
        )}
        <div
          hidden={!nodes.length}
          className="canvas-scale"
          style={{ width: width * zoom, height: height * zoom }}
        >
          <div
            ref={plane}
            className="canvas-plane"
            style={{ width, height, transform: `scale(${zoom})` }}
          >
            {showLines && (
              <svg
                className="canvas-wires"
                width={width}
                height={height}
                aria-hidden="true"
              >
                <defs>
                  <marker
                    id="flow-tip"
                    markerWidth="4"
                    markerHeight="4"
                    refX="3.75"
                    refY="2"
                    orient="auto"
                  >
                    <path d="M0,0 L4,2 L0,4 Z" fill="var(--muted)" />
                  </marker>
                </defs>
                {drawnRoutes.map((route) => {
                  const { edge: e, points, path, midpoint, kind } = route;
                  if (!points.length) return null;
                  return (
                    <g
                      key={`${e.from}-${e.to}`}
                      className={`canvas-route from-${kind}`}
                      data-current={
                        (!testMode &&
                          (e.from === current || e.to === current)) ||
                        undefined
                      }
                      data-sim-status={
                        testMode
                          ? simulation.frame.visited.has(e.to) &&
                            simulation.frame.visited.has(e.from)
                            ? simulation.frame.activeNode === e.to
                              ? "running"
                              : ["failed", "blocked", "stopped"].includes(
                                    simulation.frame.nodes[e.to],
                                  )
                                ? "failed"
                                : "done"
                            : "pending"
                          : undefined
                      }
                    >
                      <path className="canvas-wire-halo" d={path} fill="none" />
                      {palette === "rgb" && (
                        <path
                          className="canvas-wire-glow"
                          d={path}
                          fill="none"
                          stroke="currentColor"
                        />
                      )}
                      <path
                        className="canvas-wire-line"
                        d={path}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        markerEnd="url(#flow-tip)"
                      />
                      {(!("label" in route) || route.label) && (
                        <text
                          textAnchor={stacked ? "end" : "middle"}
                          x={midpoint.x}
                          y={midpoint.y + (stacked ? 4 : -11)}
                        >
                          {e.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            )}
            {linkPoint &&
              (() => {
                const source = nodes.find((n) => n.id === linkPoint.from);
                if (!source) return null;
                const outlet = stacked
                  ? phoneOutlet(
                      source,
                      manyStarts && source.kind === "triggers",
                    )
                  : { x: source.x + 260, y: source.y + 65 };
                return (
                  <svg
                    className="canvas-wire-preview"
                    width={width}
                    height={height}
                    aria-hidden="true"
                  >
                    <path
                      d={
                        stacked
                          ? `M ${outlet.x} ${outlet.y} C ${outlet.x} ${outlet.y + 55}, ${linkPoint.x} ${linkPoint.y - 55}, ${linkPoint.x} ${linkPoint.y}`
                          : `M${outlet.x} ${outlet.y} C${outlet.x + 80} ${outlet.y},${linkPoint.x - 80} ${linkPoint.y},${linkPoint.x} ${linkPoint.y}`
                      }
                    />
                  </svg>
                );
              })()}
            {nodes.map((n) => {
              const { row, summary, branches, preview } = presentations.get(
                n.id,
              )!;
              return (
                <article
                  className={
                    "canvas-node canvas-" +
                    n.kind +
                    (n.id === linkFrom ? " is-connecting" : "") +
                    (connectableIds.has(n.id) ? " is-connectable" : "")
                  }
                  data-node-id={n.id}
                  data-current={(!testMode && n.id === current) || undefined}
                  data-sim-status={
                    testMode
                      ? simulation.frame.nodes[n.id] || "pending"
                      : undefined
                  }
                  data-disabled={row?.enabled === false ? "true" : undefined}
                  data-selected={
                    n.path &&
                    selected &&
                    JSON.stringify(n.path) ===
                      JSON.stringify(selected.slice(0, n.path.length))
                      ? "true"
                      : undefined
                  }
                  key={n.id}
                  style={{
                    left: 0,
                    top: 0,
                    width: n.width,
                    transform: `translate(${n.x}px, ${n.y}px)`,
                  }}
                  onPointerDown={(e) => {
                    if (testMode || stacked || linkFrom) return;
                    if (
                      e.button !== 0 ||
                      (e.target as HTMLElement).closest(
                        ".canvas-delete, .canvas-port",
                      )
                    )
                      return;
                    suppressClick.current = false;
                    const target =
                      (e.target as HTMLElement).closest("button") ||
                      e.currentTarget;
                    target.setPointerCapture(e.pointerId);
                    drag.current = {
                      id: n.id,
                      x: n.x,
                      y: n.y,
                      startX: e.clientX,
                      startY: e.clientY,
                    };
                  }}
                  onPointerMove={(e) => {
                    const d = drag.current;
                    if (d?.id !== n.id) return;
                    if (!(e.buttons & 1)) {
                      flushMove();
                      drag.current = null;
                      return;
                    }
                    if (
                      Math.hypot(e.clientX - d.startX, e.clientY - d.startY) <
                        5 &&
                      !suppressClick.current
                    )
                      return;
                    suppressClick.current = true;
                    scheduleMove(
                      n.id,
                      d.x + (e.clientX - d.startX) / zoom,
                      d.y + (e.clientY - d.startY) / zoom,
                    );
                  }}
                  onPointerUp={() => {
                    flushMove();
                    drag.current = null;
                  }}
                  onPointerCancel={() => {
                    drag.current = null;
                    suppressClick.current = false;
                  }}
                  onLostPointerCapture={() => {
                    flushMove();
                    drag.current = null;
                  }}
                  onClickCapture={(e) => {
                    if (!stacked && suppressClick.current) {
                      e.preventDefault();
                      e.stopPropagation();
                      suppressClick.current = false;
                    }
                  }}
                >
                  <button
                    type="button"
                    className="canvas-drag"
                    disabled={stacked && testMode}
                    onClick={
                      stacked && n.path
                        ? () =>
                            linkFrom ? selectTarget(n.id) : selectCard(n.path!)
                        : undefined
                    }
                    aria-label={
                      (stacked
                        ? t("Rediger kort: ", "Edit card: ")
                        : t("Flytt kort: ", "Move card: ")) +
                      (row?.alias || summary.title)
                    }
                    onKeyDown={(e) => {
                      if (testMode || stacked) return;
                      const delta: { [k: string]: [number, number] } = {
                        ArrowLeft: [-20, 0],
                        ArrowRight: [20, 0],
                        ArrowUp: [0, -20],
                        ArrowDown: [0, 20],
                      };
                      if (delta[e.key]) {
                        e.preventDefault();
                        move(
                          n.id,
                          n.x + delta[e.key][0],
                          n.y + delta[e.key][1],
                        );
                      }
                    }}
                  >
                    {n.kind === "triggers" ? (
                      <Zap size={15} />
                    ) : n.kind === "conditions" ? (
                      <Filter size={15} />
                    ) : (
                      <Play size={15} />
                    )}
                    <span>
                      {n.kind === "triggers"
                        ? t("NÅR", "WHEN")
                        : n.kind === "conditions"
                          ? t("OG", "AND")
                          : n.kind === "actions"
                            ? t("SÅ", "THEN")
                            : t("START", "START")}
                      {n.path &&
                        config[n.kind]?.length > 1 &&
                        " " + (Number(n.path[1]) + 1)}
                    </span>
                    {!stacked && (
                      <GripHorizontal className="flow-grip" size={17} />
                    )}
                  </button>
                  {testMode && (
                    <span className="canvas-test-badge">
                      {simulationStatus(simulation.frame.nodes[n.id], lang)}
                    </span>
                  )}
                  {stacked &&
                    n.kind === "triggers" &&
                    Number(n.path?.[1]) > 0 && (
                      <span className="flow-or">{t("eller", "or")}</span>
                    )}
                  <CanvasCardContent
                    path={n.path}
                    kind={n.kind}
                    row={row}
                    home={home}
                    summary={summary}
                    branches={branches.length}
                    preview={preview}
                    steps={testMode ? simulation.frame.steps : undefined}
                    lang={lang}
                    onSelect={linkFrom ? () => selectTarget(n.id) : selectCard}
                  />
                  {n.path && !testMode && (
                    <button
                      type="button"
                      className="canvas-delete"
                      aria-label={
                        t("Fjern kort: ", "Remove card: ") +
                        (row?.alias || summary.title)
                      }
                      onClick={() => setDeleting(n.path)}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                  {showLines && (
                    <>
                      {n.kind !== "triggers" && (
                        <button
                          type="button"
                          className="canvas-port in"
                          disabled={testMode}
                          data-input-node={n.id}
                          aria-label={
                            t("Koble til: ", "Connect to: ") +
                            (row?.alias || summary.title)
                          }
                          onClick={() => selectTarget(n.id)}
                        >
                          <Plus size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="canvas-port out"
                        data-shared={
                          (stacked && n.kind === "triggers" && manyStarts) ||
                          undefined
                        }
                        disabled={testMode}
                        aria-label={
                          t("Start kobling fra: ", "Connect from: ") +
                          (row?.alias || summary.title)
                        }
                        aria-pressed={linkFrom === n.id}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          suppressClick.current = false;
                          ignorePortClick.current = false;
                          e.currentTarget.setPointerCapture(e.pointerId);
                          wireDrag.current = {
                            x: e.clientX,
                            y: e.clientY,
                            moved: false,
                          };
                          // Keep the canvas in place until a port gesture has ended.
                          // Opening the toolbar here would shift the drop target.
                        }}
                        onPointerMove={(e) => {
                          const d = wireDrag.current;
                          if (!d) return;
                          if (
                            Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5 &&
                            !d.moved
                          )
                            return;
                          d.moved = true;
                          const rect = plane.current!.getBoundingClientRect();
                          setLinkPoint({
                            from: n.id,
                            x: (e.clientX - rect.left) / zoom,
                            y: (e.clientY - rect.top) / zoom,
                          });
                        }}
                        onPointerUp={(e) => {
                          const d = wireDrag.current;
                          if (!d) return;
                          if (d.moved) {
                            ignorePortClick.current = true;
                            const target = document
                              .elementFromPoint(e.clientX, e.clientY)
                              ?.closest("[data-input-node]")
                              ?.getAttribute("data-input-node");
                            beginConnection(n.id, target ?? undefined);
                            if (!target)
                              setConnectionMessage(
                                t(
                                  "Velg et målkort i listen eller trykk på pluss på kortet.",
                                  "Pick a target from the list or tap its plus sign.",
                                ),
                              );
                          }
                          setLinkPoint(null);
                          wireDrag.current = null;
                        }}
                        onPointerCancel={cancelConnection}
                        onLostPointerCapture={() => {
                          wireDrag.current = null;
                          setLinkPoint(null);
                        }}
                        onClick={() => {
                          if (ignorePortClick.current) {
                            ignorePortClick.current = false;
                            return;
                          }
                          beginConnection(n.id);
                        }}
                      >
                        <span />
                      </button>
                    </>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      </div>
      {routes.some((r) => !r.points.length) && (
        <p role="status" className="canvas-help">
          {t(
            "Flytt kortene litt fra hverandre for å vise alle forbindelsene.",
            "Move overlapping cards apart to show all connections.",
          )}
        </p>
      )}
      <footer className="studio-footer">
        {!testMode && !!nodes.length && (
          <FlowNavigator
            nodes={graph.nodes}
            current={current}
            jump={jump}
            lang={lang}
            title={(node) => presentations.get(node.id)?.summary.title || ""}
          />
        )}
        {testMode ? (
          <span>
            {t(
              "Velg et kort for å se teststeget",
              "Select a card to inspect its test step",
            )}
          </span>
        ) : !config.triggers.length && nodes.length > 0 ? (
          <button
            type="button"
            className="flow-next"
            onClick={() => openLibrary("triggers")}
          >
            <Plus size={16} />
            {t("Velg en hendelse", "Choose an event")}
          </button>
        ) : !config.actions.length && nodes.length > 0 ? (
          <button
            type="button"
            className="flow-next"
            onClick={() => openLibrary("actions")}
          >
            <Plus size={16} />
            {t("Velg en handling", "Choose an action")}
          </button>
        ) : (
          nodes.length > 0 && (
            <span className="flow-tip">
              {t(
                "Trykk for å redigere · dra for å flytte",
                "Select to edit · drag to move",
              )}
            </span>
          )
        )}
        {!testMode &&
          !linkFrom &&
          config.actions.length > 0 &&
          nodes.length > 2 && (
            <button
              type="button"
              className="flow-connect-start"
              aria-label={t("Koble kort", "Connect cards")}
              onClick={() =>
                beginConnection(
                  current && presentations.has(current)
                    ? current
                    : (nodes.find((n) => n.kind === "conditions") || nodes[0])
                        .id,
                )
              }
            >
              <Link2 size={17} />
              {t("Koble", "Connect")}
            </button>
          )}
        {!testMode && !linkFrom && !!config.triggers.length && (
          <button
            type="button"
            className="flow-connect-start flow-add-branch"
            aria-label={t("Legg til forgrening", "Add branch")}
            disabled={!canAdd}
            onClick={() => {
              setShowBranches(true);
              setShowOptions(false);
            }}
          >
            <GitBranch size={16} />
            {t("Grener", "Branches")}
          </button>
        )}
        <details className="studio-help" hidden={testMode}>
          <summary aria-label={t("Slik bruker du lerretet", "Canvas help")}>
            <HelpCircle size={15} />
            <span>{t("Slik bruker du lerretet", "Canvas help")}</span>
          </summary>
          <div>
            <strong>{t("Bygg med kort", "Build with cards")}</strong>
            <p>
              {t(
                "Plasseringer er midlertidige. Lagre for å ta i bruk stegene. Angre og Gjør om gjelder endringer i steg.",
                "Positions are temporary. Save to apply the steps. Undo and Redo apply to step edits.",
              )}
            </p>
            <p>
              {t(
                "Velg Grener for å legge til et nytt valg eller flere samtidige handlinger. Velg Koble for å sette sammen kort du allerede har. Du kan også dra fra prikken til pluss på et annet kort.",
                "Use Branches to add choices or parallel paths. Connect combines existing cards. You can also drag from the dot to another card’s plus sign.",
              )}
            </p>
            <p>
              {stacked
                ? t(
                    "Sveip opp og ned gjennom flyten. Slå av Loddrett flyt i Visningsvalg for å plassere kort fritt.",
                    "Swipe up and down through the flow. Turn off Vertical flow in View options to position cards freely.",
                  )
                : t(
                    "Flytt arbeidsflaten ved å dra i et tomt område. Bruk + og − for zoom, eller Vis hele flyten for å finne tilbake. Esc avbryter en kobling.",
                    "Drag empty space to pan. Use + and − to zoom, or Fit flow to find your cards. Esc cancels a connection.",
                  )}
            </p>
          </div>
        </details>
        {testMode && (
          <small>
            {t(
              "Testverdier og kjørelogg er midlertidige og blir ikke lagret.",
              "Test values and trace are temporary and are not saved.",
            )}
          </small>
        )}
      </footer>
    </section>
  );
}

const CanvasCardContent = memo(function CanvasCardContent({
  path,
  kind,
  row,
  home,
  summary,
  branches,
  preview,
  steps,
  lang,
  onSelect,
}: {
  path: FlowPath | null;
  kind: FlowKey | "gate";
  row: any;
  home: Home;
  summary: { title: string; detail: string };
  branches: number;
  preview: ReturnType<typeof branchPreview>;
  steps?: Record<string, SimStatus>;
  lang: string;
  onSelect: (path: FlowPath) => void;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const rgb =
    (row?.action ?? row?.service) === "light.turn_on"
      ? rgbToHex((row.data ?? row.data_template)?.rgb_color)
      : null;
  return (
    <button
      type="button"
      className="canvas-node-content"
      disabled={!path}
      onClick={() => path && onSelect(path)}
    >
      <span className="canvas-card-icon">
        {rgb && (
          <i
            className="flow-color-sample"
            style={{ color: rgb }}
            aria-hidden="true"
          />
        )}
        <FlowArtwork
          row={row}
          kind={kind === "gate" ? "triggers" : kind}
          home={home}
          size={40}
        />
      </span>
      <strong>{summary.title}</strong>
      {preview.length === 0 && (
        <span>{summary.detail.replace(/(\d) %/g, "$1\u00a0%")}</span>
      )}
      {preview.length > 0 && (
        <span className="flow-lanes">
          {preview.slice(0, 4).map((lane, i) => {
            const status = steps
              ? lane.paths
                  .map((path) => steps[path])
                  .filter(Boolean)
                  .at(-1)
              : undefined;
            return (
              <span
                key={i}
                className="flow-lane-summary"
                data-lane={lane.color}
                data-status={status}
              >
                <b>{lane.label}</b>
                <span>{lane.title}</span>
                {status && <em>{simulationStatus(status, lang)}</em>}
              </span>
            );
          })}
          {preview.length > 4 && (
            <b>
              +{preview.length - 4} {t("til", "more")}
            </b>
          )}
        </span>
      )}
      {branches > 0 && !preview.length && (
        <small>
          <GitBranch size={14} />
          {t("Åpne delflyt", "Open subflow")} · {branches} {t("deler", "parts")}
        </small>
      )}
      {row?.enabled === false && (
        <small>{t("Deaktivert · hoppes over", "Disabled · skipped")}</small>
      )}
      {kind === "conditions" && (
        <small>{t("Nei → stopp dette løpet", "No → stop this run")}</small>
      )}
    </button>
  );
});
