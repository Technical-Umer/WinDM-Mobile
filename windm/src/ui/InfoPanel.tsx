// v2 Info panel (Figma "Info panel"): icon + name + status label + buttons on top, then equal groups of grey label /
// value rows. White 3 % surface with a divider on top.
import { makeStyles, mergeClasses, tokens } from "@fluentui/react-components";
import { motion, useMotionValue, useSpring } from "motion/react";
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { c } from "../theme";
import { I } from "../icons";
import { Button } from "./Button";
import { useMobile } from "./Card";

const COLLAPSED_KEY = "windm-info-collapsed";
const HEIGHT_KEY = "windm-info-height";
// Owner (v1.8 test #59): every info panel is as tall as the torrent Speed tab (298 px, measured in the app), so it no
// longer jumps between downloads and tabs. Drag its top edge from -25 % to +25 %, with a stop at 298; dragging more
// than 25 % down folds it to its heading row.
export const PANEL_HEIGHT = 298;
const MIN_H = Math.round(PANEL_HEIGHT * 0.75);
const MAX_H = Math.round(PANEL_HEIGHT * 1.25);
// Owner (FEEDBACK #87): the drag must be really smooth with only a subtle stop at the default height. The height is a
// spring (Motion) that follows the pointer, so nothing jumps: near 298 the panel moves slower (a soft detent instead of
// a hard snap), past the limits it gives a little (rubber band) and settles back on release, and folding / unfolding
// animates down to the heading row instead of cutting to it.
const DETENT = 12; // px around the default where the panel moves at a fraction of the pointer's speed
const FOLD_AT = MIN_H - 24; // dragged this far down: folded
const SPRING = { stiffness: 700, damping: 52, mass: 0.5 };
const PAD = 12 + 14 + 1; // root padding top + bottom + the top border
const readHeight = () => {
  try {
    const h = Number(localStorage.getItem(HEIGHT_KEY));
    return h >= MIN_H && h <= MAX_H ? h : PANEL_HEIGHT;
  } catch {
    return PANEL_HEIGHT;
  }
};
const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
};

const useStyles = makeStyles({
  root: {
    position: "relative",
    boxSizing: "border-box",
    flexShrink: 0,
    backgroundColor: c.infoPanel,
    borderTop: `1px solid ${c.divider}`,
    margin: "0 -12px",
    overflow: "hidden",
    padding: "12px 16px 14px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    fontSize: "13px",
    lineHeight: "18px",
  },
  // Figma "Info panel" (175033-8418): heading row gap 10, 20 px icon, 14 px semibold name, pill, buttons on the right
  head: { display: "flex", alignItems: "center", gap: "10px", minWidth: 0 },
  title: { fontSize: "14px", lineHeight: "20px", fontWeight: tokens.fontWeightSemibold, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 },
  actions: { marginLeft: "auto", display: "flex", gap: "10px", flexShrink: 0 },
  // three groups, 300 px each, 40 px apart; label column 84 px
  groups: { display: "flex", flexWrap: "wrap", columnGap: "40px", rowGap: "12px" },
  group: { display: "flex", flexDirection: "column", gap: "4px", flex: "0 1 300px", minWidth: "200px" },
  groupTitle: { fontWeight: tokens.fontWeightSemibold, fontSize: "12px", lineHeight: "16px", color: c.text2 },
  row: { display: "flex", gap: "8px", minWidth: 0 },
  label: { width: "84px", flexShrink: 0, color: c.text3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  value: { flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 },
  inner: { display: "flex", flexDirection: "column", gap: "12px", minWidth: 0, minHeight: 0, flex: 1 },
  // What's under the heading scrolls inside the fixed height.
  scroll: { display: "flex", flexDirection: "column", gap: "12px", minHeight: 0, flex: 1, overflowY: "auto", overflowX: "hidden" },
  // The top edge is the drag handle (8 px tall, centred on the line); the line shows stronger while hovered.
  grip: {
    position: "absolute",
    top: "-5px",
    left: 0,
    right: 0,
    height: "9px",
    zIndex: 1,
    cursor: "row-resize",
    "::after": { content: '""', position: "absolute", left: 0, right: 0, top: "4px", height: "1px", backgroundColor: "transparent", transitionProperty: "background-color", transitionDuration: tokens.durationFaster },
    ":hover::after": { backgroundColor: c.text3 },
  },
  empty: { color: c.text2 },
  rootMobile: { margin: 0, maxWidth: "100%" },
  rootSheet: {
    margin: 0,
    padding: 0,
    backgroundColor: "transparent",
    borderTop: "none",
    overflow: "visible",
    height: "auto",
    maxWidth: "100%",
  },
  headMobile: { flexWrap: "wrap", rowGap: "8px", columnGap: "8px" },
  titleMobile: {
    flex: "1 1 180px",
    whiteSpace: "normal",
    overflow: "visible",
    textOverflow: "clip",
    overflowWrap: "anywhere",
    wordBreak: "break-word",
  },
  // Phones: the buttons share one row in equal columns (owner, 2026-12-11: three buttons took two rows).
  actionsMobile: {
    marginLeft: 0,
    width: "100%",
    display: "grid",
    gridAutoFlow: "column",
    gridAutoColumns: "minmax(0, 1fr)",
    alignItems: "center",
    gap: "8px",
    "& > button, & > a": { minHeight: "40px", minWidth: 0, width: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  },
  // Phones: groups two to a row (Progress beside Connection), a `wide` group (File) across both; the sheet was a tall
  // list of single rows (owner, 2026-12-11).
  groupsMobile: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", rowGap: "14px", columnGap: "16px" },
  groupMobile: { flex: "1 1 auto", minWidth: 0, width: "100%", gap: "6px" },
  groupWide: { gridColumn: "1 / -1" },
  // In a half-width group the label sits over its value (an 84 px label left too little room for "1.2 GB of 4 GB").
  rowStacked: { flexDirection: "column", gap: "0px" },
  labelStacked: { width: "auto", fontSize: "11px", lineHeight: "14px" },
  valueMobile: { whiteSpace: "normal", overflow: "visible", textOverflow: "clip", overflowWrap: "anywhere", wordBreak: "break-word" },
  scrollSheet: { overflow: "visible", flex: "none" },
});

export interface InfoGroup {
  title: string;
  rows: [string, ReactNode][];
  /** Phones: across both columns (long values such as a folder). */
  wide?: boolean;
}

/** A row that says nothing ("—", empty), left out on phones to keep the sheet short. */
const emptyValue = (v: ReactNode) => v === "—" || v === "" || v === null || v === undefined;

/** `motionKey`: when it changes (another download clicked), the content fades in (Motion). */
/** `body`: content under the heading instead of / before the groups (Torrents tabs); `labelWidth`: Torrents 96 px. */
/** `noFold`: no fold arrow (several rows picked, FEEDBACK #91). */
/** `sheet`: renders inside a mobile details sheet (auto height, no drag grip or fold chevron). */
export function InfoPanel({ icon, title, status, actions, groups, body, labelWidth, empty, motionKey, noFold, sheet }: { icon?: ReactNode; title?: ReactNode; status?: ReactNode; actions?: ReactNode; groups?: InfoGroup[]; body?: ReactNode; labelWidth?: number; empty?: ReactNode; motionKey?: string; noFold?: boolean; sheet?: boolean }) {
  const s = useStyles();
  const isMobile = useMobile();
  const compact = isMobile || !!sheet;
  // Owner (FEEDBACK #25): a chevron folds the panel to its heading row; remembered.
  const [folded, setFoldedState] = useState(readCollapsed);
  const [height, setHeight] = useState(readHeight);
  const setFolded = (f: boolean) => {
    setFoldedState(f);
    try {
      localStorage.setItem(COLLAPSED_KEY, f ? "1" : "0");
    } catch {
      /* not kept */
    }
  };
  const headRef = useRef<HTMLDivElement>(null);
  const emptyRef = useRef<HTMLSpanElement>(null);
  const foldedHeight = () => (headRef.current?.offsetHeight ?? emptyRef.current?.offsetHeight ?? 32) + PAD;
  // `target` is where the panel should be; `shown` springs after it (what's drawn).
  const target = useMotionValue(folded ? 59 : height);
  const shown = useSpring(target, SPRING);
  // The real folded height is known once the heading is drawn; a folded panel starts there without animating.
  useLayoutEffect(() => {
    if (folded) {
      target.jump(foldedHeight());
      shown.jump(foldedHeight());
    }
  }, []);
  const fold = () => {
    target.set(folded ? height : foldedHeight());
    setFolded(!folded);
  };
  const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId); // keeps the drag when the pointer leaves the thin edge
    } catch {
      /* window listeners below still follow it */
    }
    const startY = e.clientY;
    const start = folded ? foldedHeight() : shown.get();
    const low = foldedHeight();
    let raw = start;
    const move = (ev: PointerEvent) => {
      raw = start + (startY - ev.clientY);
      let v = raw;
      if (Math.abs(raw - PANEL_HEIGHT) <= DETENT) v = PANEL_HEIGHT + (raw - PANEL_HEIGHT) * 0.25; // soft stop
      else if (raw > MAX_H) v = MAX_H + Math.min(24, (raw - MAX_H) * 0.25); // gives a little past the top limit
      else if (raw < MIN_H && raw >= FOLD_AT) v = MIN_H - (MIN_H - raw) * 0.4; // resists before it folds
      else if (raw < FOLD_AT) v = Math.max(low, raw); // folding: follows the pointer down to the heading row
      target.set(v);
      setFoldedState(raw < FOLD_AT);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      const f = raw < FOLD_AT;
      const h = Math.abs(raw - PANEL_HEIGHT) <= DETENT ? PANEL_HEIGHT : Math.min(MAX_H, Math.max(MIN_H, Math.round(raw)));
      setFolded(f);
      target.set(f ? low : h); // settles on the stop / the limit with the spring
      if (f) return;
      setHeight(h);
      try {
        localStorage.setItem(HEIGHT_KEY, String(h));
      } catch {
        /* not kept */
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const reset = () => {
    setHeight(PANEL_HEIGHT);
    setFolded(false);
    target.set(PANEL_HEIGHT);
    try {
      localStorage.removeItem(HEIGHT_KEY);
    } catch {
      /* not kept */
    }
  };
  const isFolded = !sheet && folded;
  return (
    // data-no-box: a click on the panel's empty space is not "empty space" for the table, so the row stays picked
    // (FEEDBACK #166).
    <motion.section
      className={mergeClasses(s.root, compact && s.rootMobile, sheet && s.rootSheet)}
      aria-label="Information"
      style={sheet ? undefined : { height: shown }}
      data-no-box=""
    >
      {!sheet && <div className={s.grip} role="separator" aria-orientation="horizontal" aria-label="Resize the information panel" onPointerDown={drag} onDoubleClick={reset} />}
      {groups || body ? (
        <motion.div key={motionKey} className={s.inner} initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: "easeOut" }}>
          <div ref={headRef} className={mergeClasses(s.head, compact && s.headMobile)}>
            {icon}
            <span className={mergeClasses(s.title, compact && s.titleMobile)}>{title}</span>
            {status}
            {(actions || (!noFold && !sheet)) && (
              <div className={mergeClasses(s.actions, compact && s.actionsMobile)}>
                {actions}
                {!noFold && !sheet && (
                  <Button
                    look="icon"
                    data-mobile-touch=""
                    label={folded ? "Show details" : "Hide details"}
                    aria-expanded={!folded}
                    icon={folded ? <I.ChevronUp size={16} /> : <I.ChevronDown size={16} />}
                    onClick={fold}
                  />
                )}
              </div>
            )}
          </div>
          {/* Stays drawn while folded so folding can animate; the panel's edge clips it. */}
          <div className={mergeClasses(s.scroll, sheet && s.scrollSheet)} aria-hidden={isFolded || undefined} inert={isFolded || undefined}>
          {body}
          {groups && <div className={mergeClasses(s.groups, compact && s.groupsMobile)}>
            {groups
              .map((g) => (compact ? { ...g, rows: g.rows.filter(([, v]) => !emptyValue(v)) } : g))
              .filter((g) => g.rows.length > 0)
              .map((g, _i, shown) => {
                // Half width only beside another half-width group; an odd one out takes the whole row.
                const halves = shown.filter((x) => !x.wide);
                const wide = !compact || g.wide || halves.length === 1 || (halves.length % 2 === 1 && halves[halves.length - 1] === g);
                const stacked = compact && !wide;
                return (
              <div key={g.title} className={mergeClasses(s.group, compact && s.groupMobile, compact && wide && s.groupWide)}>
                <span className={s.groupTitle}>{g.title}</span>
                {g.rows.map(([k, v]) => (
                  <div key={k} className={mergeClasses(s.row, stacked && s.rowStacked)}>
                    <span className={mergeClasses(s.label, stacked && s.labelStacked)} style={labelWidth && !stacked ? { width: labelWidth } : undefined}>
                      {k}
                    </span>
                    <span className={mergeClasses(s.value, compact && s.valueMobile)} title={typeof v === "string" ? v : undefined}>
                      {v}
                    </span>
                  </div>
                ))}
              </div>
                );
              })}
          </div>}
          </div>
        </motion.div>
      ) : (
        <span ref={emptyRef} className={s.empty}>{empty}</span>
      )}
    </motion.section>
  );
}
