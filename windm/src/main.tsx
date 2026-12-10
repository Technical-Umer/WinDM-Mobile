// First: changes Animate UI's motion defaults before any of its parts load (lib/motion-defaults.ts).
import "./lib/motion-defaults";
import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
const App = lazy(() => import("./App").then((m) => ({ default: m.App })));
import "./global.css";
import { watchScrollBars } from "./scrollnear";
import { watchPress } from "./press";
import "./tailwind.css";
import { AnimateUIProvider } from "@animate-ui/react/provider";

watchScrollBars();
watchPress();

// No browser menu or browser keys in WinDM's page (owner, 2026-11-28: a long press or right-click showed the WebView's
// Back, Refresh, Save as, Print). Text fields keep their Cut / Copy / Paste menu. Blocked keys: reload (F5, Ctrl+R),
// print (Ctrl+P), back / forward (Alt+arrows, mouse back keys) and the find bar (Ctrl+F, F3), which would reload or
// break the app page.
const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input, textarea, [contenteditable="true"]');
window.addEventListener("contextmenu", (e) => {
  if (!typing(e.target)) e.preventDefault();
});
window.addEventListener(
  "keydown",
  (e) => {
    const k = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    const browserKey =
      k === "f5" || k === "f3" || k === "browserback" || k === "browserforward" || k === "browserrefresh" ||
      (ctrl && (k === "r" || k === "p" || k === "f" || k === "g" || k === "u" || k === "s")) ||
      (e.altKey && (k === "arrowleft" || k === "arrowright"));
    if (browserKey) {
      e.preventDefault();
      // Still WinDM's own shortcuts (Ctrl+F search, Ctrl+Shift+R resume all…): ui/Table.tsx usePageKeys lets these through.
      (e as KeyboardEvent & { windmBrowserKey?: boolean }).windmBrowserKey = true;
    }
  },
  { capture: true },
);
window.addEventListener("mouseup", (e) => {
  if (e.button === 3 || e.button === 4) e.preventDefault(); // mouse back / forward buttons
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {/* Animate UI's motion settings: ticks draw in like on animate-ui.com; Android's "Remove animations" is followed
        (reducedMotion "user"). */}
    <AnimateUIProvider checkAnimation="draw" reducedMotion="user">
      <Suspense fallback={null}>
        <App />
      </Suspense>
    </AnimateUIProvider>
  </React.StrictMode>,
);
