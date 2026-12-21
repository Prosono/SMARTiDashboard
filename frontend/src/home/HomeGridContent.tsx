import {
  useContext,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import { Maximize2 } from "lucide-react";
import { SettingsDialog } from "./SettingsDialog";
import type { CardConfig } from "./homeGridModel";
import {
  CardPresentation,
  cardImageURL,
  photoImages,
} from "./CardPresentation";
import type { CardTone } from "./cardToneModel";
import { MobileCardTile, type MobileCardProps } from "./MobileCardTile";
import { CardCamera, CardLivePreview } from "./CardLivePreview";
import type { CameraHandoff } from "./cameraPlayback";
import { MetricDeviceRenderer } from "./MetricDetails";

/** Cards never scroll internally. Unusually dense/small cards offer the full view. */
export function HomeGridContent({
  children,
  title,
  lang,
  editing,
  config,
  tone,
  lightStyle,
  mobile,
  phoneContent,
  openDetails,
}: {
  children: ReactNode;
  title: string;
  lang: string;
  editing: boolean;
  config?: CardConfig;
  tone: CardTone;
  lightStyle?: CSSProperties;
  mobile?: MobileCardProps;
  phoneContent?: (open: () => void) => ReactNode;
  openDetails?: () => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const camera = useRef<CameraHandoff | null>(null);
  const [overflow, setOverflow] = useState(false);
  const [expanded, expand] = useState(false);
  const renderDevice = useContext(MetricDeviceRenderer);
  const active =
    expanded &&
    mobile &&
    (!config ||
      (["auto", "compact"].includes(config.type) && config.sources.length <= 1))
      ? mobile.home.controls.find(
          (control) => control.entity_id === mobile.card.entityId,
        )
      : undefined;
  const device =
    active && !["camera", "calendar", "weather"].includes(active.domain)
      ? active
      : undefined;

  useLayoutEffect(() => {
    if (mobile) return;
    const frame = viewport.current!,
      node = content.current!;
    let request: number | null = null;
    const measure = () => {
      if (request !== null) cancelAnimationFrame(request);
      request = requestAnimationFrame(() => {
        // The footer overlays only an overflowing preview, never changes its
        // measured height and cannot create a resize/measurement feedback loop.
        setOverflow(
          node.scrollHeight > frame.clientHeight + 2 ||
            node.scrollWidth > frame.clientWidth + 2,
        );
        request = null;
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    Array.from(node.children).forEach((child) => observer.observe(child));
    node.addEventListener("load", measure, true);
    measure();
    return () => {
      observer.disconnect();
      node.removeEventListener("load", measure, true);
      if (request !== null) cancelAnimationFrame(request);
    };
  }, [children, editing, !!mobile]);
  useEffect(() => expand(false), [!!mobile]);
  const open = openDetails || (() => expand(true));

  return (
    <CardCamera.Provider value={camera}>
      {mobile && config?.type === "button" ? (
        children
      ) : mobile && phoneContent ? (
        phoneContent(open)
      ) : mobile ? (
        <MobileCardTile {...mobile} onOpen={open} />
      ) : (
        <div
          ref={viewport}
          className="home-canvas-viewport"
          data-overflow={overflow}
          data-card-image={config?.image}
        >
          {config &&
            cardImageURL(config.image) &&
            config.type !== "picture" &&
            config.type !== "button" && (
              <img
                className="personal-card-backdrop"
                data-photo={photoImages.has(config.image) || undefined}
                src={cardImageURL(config.image)}
                alt=""
              />
            )}
          <div
            ref={content}
            className="home-canvas-content"
            {...(editing || expanded || overflow ? { inert: true } : {})}
          >
            <CardLivePreview.Provider value={!editing && !expanded}>
              {children}
            </CardLivePreview.Provider>
          </div>
          {overflow && !editing && (
            <button
              className="home-canvas-expand"
              aria-label={`${lang === "en" ? "Show full card" : "Vis hele kortet"}: ${title}`}
              onClick={open}
            >
              <span>
                <Maximize2 size={15} aria-hidden="true" />
                {lang === "en" ? "Show full card" : "Vis hele kortet"}
              </span>
            </button>
          )}
        </div>
      )}
      {expanded && (
        <SettingsDialog
          title={device && renderDevice ? device.name : title}
          presentation={device && renderDevice ? "device" : "settings"}
          lang={lang}
          onClose={() => expand(false)}
        >
          {device && renderDevice ? (
            <CardPresentation.Provider value={config || {}}>
              {renderDevice(device)}
            </CardPresentation.Provider>
          ) : (
            <div
              className="home-canvas-expanded"
              data-card-tone={tone}
              data-mobile-dialog={!!mobile || undefined}
              style={lightStyle}
            >
              {children}
            </div>
          )}
        </SettingsDialog>
      )}
    </CardCamera.Provider>
  );
}
