import type { Control } from "../types";

const labels = {
  press: ["Trykk", "Press"],
  activate: ["Aktiver", "Activate"],
  toggle: ["Veksle av/på", "Toggle on/off"],
  turn_on: ["Slå på", "Turn on"],
  turn_off: ["Slå av", "Turn off"],
  open_cover: ["Åpne", "Open"],
  stop_cover: ["Stopp", "Stop"],
  close_cover: ["Lukk", "Close"],
  lock: ["Lås", "Lock"],
  unlock: ["Lås opp", "Unlock"],
  media_play: ["Spill av", "Play"],
  media_pause: ["Pause", "Pause"],
  media_stop: ["Stopp", "Stop"],
  media_previous_track: ["Forrige spor", "Previous track"],
  media_next_track: ["Neste spor", "Next track"],
  start: ["Start rengjøring", "Start cleaning"],
  pause: ["Pause", "Pause"],
  return_to_base: ["Til ladestasjonen", "Return to dock"],
  locate: ["Finn støvsugeren", "Locate vacuum"],
  clean_spot: ["Punktrengjør", "Spot clean"],
  stop: ["Stopp", "Stop"],
};
export type ButtonAction = keyof typeof labels;

export function buttonLabel(action: ButtonAction, lang: string) {
  return labels[action][lang === "en" ? 1 : 0];
}

export function isPressButton(c: Pick<Control, "domain">) {
  return c.domain === "button" || c.domain === "input_button";
}

// A saved card may only invoke the action the user picked. Never substitute
// another action if the device disappears, changes or loses a capability.
const actionsByDomain: Record<string, ButtonAction[]> = {
  button: ["press"],
  input_button: ["press"],
  scene: ["activate"],
  script: ["activate"],
  light: ["toggle", "turn_on", "turn_off"],
  switch: ["toggle", "turn_on", "turn_off"],
  cover: ["open_cover", "stop_cover", "close_cover"],
  lock: ["lock", "unlock"],
  media_player: [
    "media_play",
    "media_pause",
    "media_stop",
    "media_previous_track",
    "media_next_track",
    "turn_on",
    "turn_off",
  ],
  vacuum: [
    "start",
    "pause",
    "return_to_base",
    "stop",
    "locate",
    "clean_spot",
    "turn_on",
    "turn_off",
  ],
};

export function buttonActions(c?: Control): ButtonAction[] {
  if (!c || !Object.hasOwn(actionsByDomain, c.domain)) return [];
  const supported = c.capabilities.flatMap((cap) => cap.actions);
  return actionsByDomain[c.domain].filter((action) =>
    action === "toggle"
      ? supported.includes("turn_on") && supported.includes("turn_off")
      : supported.includes(action),
  );
}

export function buttonCommand(c?: Control, action?: ButtonAction) {
  if (!c || !action || !buttonActions(c).includes(action)) return;
  if (action !== "toggle") return action;
  if (c.state === "on") return "turn_off";
  if (c.state === "off") return "turn_on";
}

export function needsConfirmation(action: string) {
  return [
    "press",
    "activate",
    "lock",
    "unlock",
    "open_cover",
    "close_cover",
  ].includes(action);
}
