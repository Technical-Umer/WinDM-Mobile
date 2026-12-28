// The first-time tour (owner, 2026-12-24): six short steps over the real screen, each lighting up one part of it
// (the rest dimmed) with a card that says what it's for. Shown once on first start; Settings › About › Welcome tour
// shows it again. Steps find their part by its `data-tour` mark; a step whose part isn't on screen (a tablet's wider
// layout) shows its card in the middle instead.
import { makeStyles, tokens } from "@fluentui/react-components";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { c } from "./theme";
import { Button } from "./ui/Button";

export const TOUR_KEY = "windm-tour-done";
/** Window event that starts the tour again (Settings › About › Welcome tour). */
export const TOUR_EVENT = "windm-tour";

export function tourDone(): boolean {
  try {
    return localStorage.getItem(TOUR_KEY) === "1";
  } catch {
    return true; // no storage: never nag
  }
}

function markDone() {
  try {
    localStorage.setItem(TOUR_KEY, "1");
  } catch {
    /* shown again next time, nothing worse */
  }
}

interface Step {
  /** `data-tour` mark of the part to light up; none = a card in the middle. */
  target?: string;
  title: string;
  text: string;
}

const STEPS: Step[] = [
  {
    title: "Welcome to WinDM",
    text: "Files, YouTube videos, file hosts, torrents and whole web pages: one place to download them all. Here's a quick look around.",
  },
  {
    target: "add",
    title: "Add a download",
    text: "Paste a link here. You can also share a link to WinDM from any app, like YouTube or your browser. Magnets and .torrent files open in Torrents.",
  },
  {
    target: "lists",
    title: "Your downloads",
    text: "Filter them by type or by state. Tap a download to follow its progress, and use ⋮ for everything else.",
  },
  {
    target: "tab",
    title: "Downloads, Torrents, Grabber, Browser",
    text: "Switch between file downloads, torrents and the Grabber, which finds every file on a web page. Browser opens WinDM's own browser: it catches downloads and blocks ads.",
  },
  {
    target: "speed",
    title: "Speed at a glance",
    text: "Your total download speed. Tap it to see more and to set a speed limit.",
  },
  {
    target: "more",
    title: "More",
    text: "The Error log and Settings.",
  },
];

const PAD = 6; // space around the lit part
const CARD_W = 320;
const GAP = 12; // between the lit part and the card

const useStyles = makeStyles({
  root: { position: "fixed", inset: 0, zIndex: 2000 },
  // Dims everything but the lit part (a huge shadow around it); takes the taps so the page can't be used meanwhile.
  hole: { position: "absolute", borderRadius: "12px", boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.62)", pointerEvents: "none" },
  ring: { position: "absolute", inset: "-2px", borderRadius: "14px", border: `2px solid ${tokens.colorBrandBackground}` },
  dim: { position: "absolute", inset: 0, backgroundColor: "rgba(0, 0, 0, 0.62)" },
  card: {
    position: "absolute",
    boxSizing: "border-box",
    padding: "16px 16px 12px",
    borderRadius: "14px",
    backgroundColor: tokens.colorNeutralBackground1, // solid, and it follows the light and dark themes
    border: `1px solid ${c.divider}`,
    boxShadow: "0 12px 32px rgba(0, 0, 0, 0.45)",
    color: c.text,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  count: { fontSize: "12px", lineHeight: "16px", color: c.text3 },
  title: { margin: 0, fontSize: "16px", lineHeight: "22px", fontWeight: 600 },
  text: { margin: 0, fontSize: "14px", lineHeight: "20px", color: c.text2 },
  foot: { display: "flex", alignItems: "center", gap: "8px", marginTop: "6px" },
  dots: { display: "flex", gap: "5px", marginRight: "auto" },
  dot: { width: "6px", height: "6px", borderRadius: "3px", backgroundColor: c.text3, opacity: 0.45 },
  dotOn: { width: "16px", backgroundColor: tokens.colorBrandBackground, opacity: 1 },
});

type Box = { x: number; y: number; w: number; h: number };

/** The lit box: every visible element with the mark, together (the three section tabs make one box). */
function boxOf(target?: string): Box | null {
  if (!target) return null;
  const rects = [...document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)]
    .map((e) => e.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.left)) - PAD;
  const y = Math.min(...rects.map((r) => r.top)) - PAD;
  const r = Math.max(...rects.map((r) => r.right)) + PAD;
  const b = Math.max(...rects.map((r) => r.bottom)) + PAD;
  return { x, y, w: r - x, h: b - y };
}

export function Tour({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useStyles();
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardH, setCardH] = useState(200);
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const step = STEPS[i];
  const last = i === STEPS.length - 1;

  useEffect(() => {
    if (open) setI(0);
  }, [open]);

  const measure = useCallback(() => {
    setVp({ w: window.innerWidth, h: window.innerHeight });
    setBox(boxOf(step?.target));
  }, [step?.target]);
  useLayoutEffect(() => {
    if (!open) return;
    measure();
    // Once more after layout settles (a sheet closing, the keyboard going away).
    const t = window.setTimeout(measure, 250);
    window.addEventListener("resize", measure);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", measure);
    };
  }, [open, measure]);

  const finish = useCallback(() => {
    markDone();
    onClose();
  }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, finish]);

  if (!open || !step) return null;

  // The card: under the lit part when it fits there, else above it, else in the middle; never off screen.
  const w = Math.min(CARD_W, vp.w - 24);
  let left = (vp.w - w) / 2;
  let top = (vp.h - cardH) / 2;
  if (box) {
    left = Math.min(Math.max(12, box.x + box.w / 2 - w / 2), vp.w - w - 12);
    const below = box.y + box.h + GAP;
    const above = box.y - GAP - cardH;
    top = below + cardH <= vp.h - 12 ? below : above >= 12 ? above : Math.max(12, (vp.h - cardH) / 2);
  }

  return (
    <div className={s.root} role="dialog" aria-modal="true" aria-labelledby="windm-tour-title" aria-describedby="windm-tour-text">
      {box ? (
        <motion.div className={s.hole} initial={false} animate={{ left: box.x, top: box.y, width: box.w, height: box.h }} transition={{ type: "spring", stiffness: 380, damping: 34 }}>
          <span className={s.ring} />
        </motion.div>
      ) : (
        <div className={s.dim} />
      )}
      <AnimatePresence mode="wait">
        <motion.div
          key={i}
          ref={(el) => {
            if (el && Math.abs(el.offsetHeight - cardH) > 1) setCardH(el.offsetHeight);
          }}
          className={s.card}
          style={{ width: w, left, top }}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16 }}
        >
          <span className={s.count}>
            {i + 1} of {STEPS.length}
          </span>
          <h2 id="windm-tour-title" className={s.title}>
            {step.title}
          </h2>
          <p id="windm-tour-text" className={s.text}>
            {step.text}
          </p>
          <div className={s.foot}>
            <span className={s.dots} aria-hidden>
              {STEPS.map((_, n) => (
                <span key={n} className={s.dot + (n === i ? ` ${s.dotOn}` : "")} />
              ))}
            </span>
            {!last && (
              <Button look="subtle" onClick={finish}>
                Skip
              </Button>
            )}
            {i > 0 && <Button onClick={() => setI(i - 1)}>Back</Button>}
            <Button look="primary" onClick={() => (last ? finish() : setI(i + 1))}>
              {last ? "Done" : i === 0 ? "Start" : "Next"}
            </Button>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
