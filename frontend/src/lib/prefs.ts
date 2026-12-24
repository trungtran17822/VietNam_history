// Per-device display preferences shared by every view (header menu and player toolbars).
import { useSyncExternalStore } from 'react';
import type { Quality } from '../scene/silk-map';
import { describeDevice, probeDevice, withChoice, type DeviceProfile } from './device';

const QUALITY_KEY = 'history_sim_quality';
const listeners = new Set<() => void>();
// The device decides the starting quality (CS-03): a software rasteriser or a weak GPU starts low. The
// user's own pick in the header menu wins over that, and is remembered per device.
const device = probeDevice();
let quality: Quality = (() => {
  try {
    const saved = localStorage.getItem(QUALITY_KEY);
    return saved === 'low' || saved === 'high' ? saved : device.quality;
  } catch {
    return device.quality;
  }
})();

export function setQuality(next: Quality) {
  quality = next;
  try {
    localStorage.setItem(QUALITY_KEY, next);
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

export const subscribeQuality = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useQuality = () =>
  useSyncExternalStore(
    subscribeQuality,
    () => quality
  );

/** The device profile with the user's quality choice applied: what the sand table should draw. */
export const deviceProfile = (): DeviceProfile => withChoice(device, quality);
export const useDeviceProfile = () => withChoice(device, useQuality());
/** One line for the header menu: the GPU tier and the model density. */
export const deviceSummary = () => describeDevice(deviceProfile());

/** Projector mode: header and footer hide, the page goes fullscreen when the browser allows it. */
export function togglePresentation() {
  const on = document.documentElement.classList.toggle('presentation-mode');
  if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  return on;
}
