import { createContext, type RefObject } from "react";
import type { CameraHandoff } from "./cameraPlayback";

// Hidden/inert canvas previews must not compete with the open card's live feed.
export const CardLivePreview = createContext(true);

// Scoped to one dashboard tile. The preview and its dialog can exchange a
// running player during the same React commit, never between users or tiles.
export const CardCamera = createContext<RefObject<CameraHandoff | null> | null>(
  null,
);
