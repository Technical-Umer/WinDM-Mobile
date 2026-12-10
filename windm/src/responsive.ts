import { useEffect, useState } from "react";

export const MOBILE_BREAKPOINT = 768;
const ANDROID_LANDSCAPE_BREAKPOINT = 960;

export function hasTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** The Android app's WebView (its browser name says Android). */
const ON_ANDROID_UA = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

/**
 * Phone layout: narrow windows, and Android phones in landscape too. Without `platform` the browser name decides,
 * so every component agrees (2026-12-10: in landscape some used the desktop layout and some the phone one, which
 * left 30 px settings rows and 16 px checkboxes on a touch screen).
 */
export function isMobileViewport(platform?: string): boolean {
  if (typeof window === "undefined") return false;
  const android = platform ? platform === "android" : ON_ANDROID_UA;
  return window.innerWidth < MOBILE_BREAKPOINT || (android && window.innerWidth < ANDROID_LANDSCAPE_BREAKPOINT);
}

export function useIsMobile(platform?: string): boolean {
  const [mobile, setMobile] = useState(() => isMobileViewport(platform));

  useEffect(() => {
    const update = () => setMobile(isMobileViewport(platform));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [platform]);

  return mobile;
}

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "range",
  "button",
  "submit",
  "reset",
  "file",
  "color",
]);

function isTextEditableElement(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const match = el.closest('input, textarea, [contenteditable="true"]');
  if (!match) return false;
  if (match instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has(match.type.toLowerCase());
  }
  return true;
}

export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const vv = window.visualViewport;
    let lastWidth = window.innerWidth;
    let baselineHeight = Math.max(window.innerHeight, vv?.height ?? 0);
    let blurTimer: number | undefined;

    const update = () => {
      const w = window.innerWidth;
      const ih = window.innerHeight;
      const vh = vv?.height ?? ih;

      if (Math.abs(w - lastWidth) > 20) {
        lastWidth = w;
        baselineHeight = Math.max(ih, vh);
      } else if (ih > baselineHeight) {
        baselineHeight = ih;
      }

      const focused = isTextEditableElement(document.activeElement);
      const shrunkVsInner = vv ? vh < ih * 0.78 : false;
      const shrunkVsBaseline =
        baselineHeight > 0 && Math.min(ih, vh) < baselineHeight * 0.78;

      setOpen(focused && (shrunkVsInner || shrunkVsBaseline));
    };

    const onFocusOut = () => {
      if (blurTimer !== undefined) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(update, 60);
    };

    update();
    vv?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", onFocusOut);

    return () => {
      if (blurTimer !== undefined) window.clearTimeout(blurTimer);
      vv?.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  return open;
}

export function useUseInAppWindows(platform?: string): boolean {
  const isMobile = useIsMobile(platform);
  return platform === "android" || isMobile || !hasTauriRuntime();
}
