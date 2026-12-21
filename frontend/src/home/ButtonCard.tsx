import { useContext, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CirclePlay,
  LoaderCircle,
  MousePointerClick,
  Power,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { api, ApiError } from "../api";
import type { Home } from "../types";
import type { CardConfig } from "./homeGridModel";
import {
  buttonActions,
  buttonCommand,
  buttonLabel,
  isPressButton,
  needsConfirmation,
} from "./buttonCardModel";
import { CardIcon, cardImageURL, photoImages } from "./CardPresentation";
import { DeviceArtwork } from "./DeviceArtwork";
import { CardLivePreview } from "./CardLivePreview";
import { SettingsDialog } from "./SettingsDialog";
import { usable } from "./homeModel";
import "./buttonCard.css";

export function ButtonCard({
  config,
  home,
  lang,
  offline,
}: {
  config: CardConfig;
  home: Home;
  lang: string;
  offline: boolean;
}) {
  const t = (nb: string, en: string) => (lang === "en" ? en : nb);
  const query = useQueryClient();
  const live = useContext(CardLivePreview);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [feedback, setFeedback] = useState<{
    message: string;
    error?: boolean;
  } | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const handle = window.setTimeout(
      () => setFeedback(null),
      feedback.error ? 8000 : 3000,
    );
    return () => window.clearTimeout(handle);
  }, [feedback]);

  const c = home.controls.find(
    (control) => control.entity_id === config.sources[0],
  );
  const action = buttonCommand(c, config.button_action);
  const target =
    c && isPressButton(c) && c.device_name && !c.name.includes(c.device_name)
      ? c.device_name + " · " + c.name
      : c?.name;
  const title = config.title || target || t("Enhet mangler", "Missing device");
  const room = home.areas.find((a) => a.area_id === c?.area_id)?.name;
  const unavailable =
    offline || !home.connected
      ? t("Frakoblet", "Disconnected")
      : !c || !usable(c)
        ? t("Utilgjengelig", "Unavailable")
        : !buttonActions(c).length
          ? t("Kun visning", "View only")
          : !action
            ? t("Handling mangler", "Missing action")
            : "";
  const disabled = busy || !!unavailable;
  const description = action ? buttonLabel(action, lang) : "";
  const status = busy
    ? t("Sender …", "Sending…")
    : unavailable || feedback?.message || description;
  const image = cardImageURL(config.image);
  const photo = photoImages.has(config.image);
  const Fallback =
    c && isPressButton(c)
      ? MousePointerClick
      : c && ["scene", "script"].includes(c.domain)
        ? CirclePlay
        : Power;
  const Indicator = busy
    ? LoaderCircle
    : unavailable || feedback?.error
      ? TriangleAlert
      : feedback
        ? Check
        : action && needsConfirmation(action)
          ? ShieldCheck
          : MousePointerClick;

  async function run(confirmed = false) {
    if (!live || disabled || pending.current || !c || !action) return;
    if (!confirmed && needsConfirmation(action)) {
      setConfirm(true);
      return;
    }
    pending.current = true;
    setBusy(true);
    setConfirm(false);
    setFeedback(null);
    try {
      const result = await api<{ status: string }>(
        "controls/" + encodeURIComponent(c.entity_id) + "/commands",
        "POST",
        { action, confirmed },
      );
      if (result.status === "failed") throw new Error("command_failed");
      setFeedback({
        message:
          result.status === "simulated"
            ? t("Kjørt i demo", "Simulated")
            : result.status === "state_updated"
              ? t("Oppdatert", "Updated")
              : t("Sendt, ikke bekreftet", "Sent, unconfirmed"),
      });
    } catch (error) {
      setFeedback({
        error: true,
        message:
          error instanceof ApiError && error.status === 403
            ? t("Ingen tilgang", "No access")
            : t(
                "Sjekk enheten før nytt forsøk",
                "Check device before retrying",
              ),
      });
    } finally {
      await query.invalidateQueries({ queryKey: ["home"] });
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="dashboard-button-card"
        data-photo={photo || undefined}
        aria-label={[title, unavailable || description].join(" · ")}
        aria-busy={busy}
        aria-haspopup={
          action && needsConfirmation(action) ? "dialog" : undefined
        }
        disabled={disabled}
        onClick={() => void run()}
      >
        {photo && image && (
          <img className="button-card-photo" alt="" src={image} />
        )}
        <span className="button-card-art" aria-hidden="true">
          {!photo && image ? (
            <img src={image} alt="" />
          ) : config.image === "auto" &&
            config.icon === "auto" &&
            c &&
            !isPressButton(c) &&
            !["scene", "script"].includes(c.domain) ? (
            <DeviceArtwork c={c} available={!unavailable} />
          ) : (
            <CardIcon fallback={Fallback} size={32} strokeWidth={1.7} />
          )}
        </span>
        <span className="button-card-copy">
          <strong>{title}</strong>
          <small>{config.title && target !== title ? target : room}</small>
        </span>
        <span role="status" aria-live="polite" className="button-card-status">
          <Indicator size={17} aria-hidden="true" />
          {status}
        </span>
      </button>
      {confirm && (
        <SettingsDialog
          title={t("Bekreft handling", "Confirm action")}
          lang={lang}
          compact
          phoneSafeArea
          onClose={() => setConfirm(false)}
        >
          <p className="button-confirm-target">
            <strong>{description}</strong> · {target || title}
            {room && " · " + room}
          </p>
          <p className="button-confirm-id">{config.sources[0]}</p>
          {c?.domain === "cover" && (
            <p>
              {t(
                "Kontroller at ingenting er i veien.",
                "Make sure the path is clear.",
              )}
            </p>
          )}
          {unavailable && <p role="alert">{unavailable}</p>}
          <div className="harmony-confirm-actions">
            <button type="button" onClick={() => setConfirm(false)}>
              {t("Avbryt", "Cancel")}
            </button>
            <button
              type="button"
              className="primary"
              disabled={disabled}
              onClick={() => void run(true)}
            >
              {t("Bekreft", "Confirm")}
            </button>
          </div>
        </SettingsDialog>
      )}
    </>
  );
}
