import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'eduexam_screen_zoom_percent';
const ZOOM_EVENT = 'eduexam-screen-zoom-change';
const MIN_ZOOM = 70;
const MAX_ZOOM = 150;
const STEP_ZOOM = 10;

function readInitialZoom(): number {
  if (typeof window === 'undefined') return 100;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = Number(raw);
    if (!Number.isNaN(parsed) && parsed >= MIN_ZOOM && parsed <= MAX_ZOOM) {
      return Math.round(parsed / STEP_ZOOM) * STEP_ZOOM;
    }
  } catch {
    // Ignore storage read restrictions
  }
  return 100;
}

function applyRootZoom(percent: number): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.fontSize = `${percent}%`;
}

export function useScreenZoom() {
  const [zoomPercent, setZoomPercent] = useState<number>(() => readInitialZoom());

  useEffect(() => {
    applyRootZoom(zoomPercent);
  }, [zoomPercent]);

  useEffect(() => {
    const onSync = (event: Event) => {
      const next = (event as CustomEvent<number>).detail;
      if (typeof next === 'number') {
        setZoomPercent(next);
      }
    };
    window.addEventListener(ZOOM_EVENT, onSync);
    return () => window.removeEventListener(ZOOM_EVENT, onSync);
  }, []);

  const updateZoom = useCallback((nextVal: number) => {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextVal));
    setZoomPercent(clamped);
    applyRootZoom(clamped);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage write restrictions
    }
    window.dispatchEvent(new CustomEvent<number>(ZOOM_EVENT, { detail: clamped }));
  }, []);

  const zoomIn = useCallback(() => {
    updateZoom(zoomPercent + STEP_ZOOM);
  }, [updateZoom, zoomPercent]);

  const zoomOut = useCallback(() => {
    updateZoom(zoomPercent - STEP_ZOOM);
  }, [updateZoom, zoomPercent]);

  const resetZoom = useCallback(() => {
    updateZoom(100);
  }, [updateZoom]);

  return {
    zoomPercent,
    zoomIn,
    zoomOut,
    resetZoom,
    canZoomIn: zoomPercent < MAX_ZOOM,
    canZoomOut: zoomPercent > MIN_ZOOM,
  };
}
