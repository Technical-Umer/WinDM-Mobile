// The footer of every "start a download" window (owner, 2026-11-28, pop-ups plan part 2; Figma pop-ups frame 86-20433,
// components "Split button · Download later" 94:13907 and "Menu button" 22:13881):
//   Cancel · Speed ▾ · Start download   (the main action at the far right)
// Speed ▾ opens the Download window's Speed flyout before the download exists. Torrents have no Speed (owner's
// decision 8). "Download later" and queues were removed on 2026-12-11 (owner: the phone app stays simple).
import { useRef, useState, type ReactNode } from "react";
import { makeStyles, mergeClasses } from "@fluentui/react-components";
import { api, hostOf } from "./api";
import { I } from "./icons";
import { Button } from "./ui/Button";
import { Grow } from "./ui/Card";
import { Popover, PopoverSurface, PopoverTrigger } from "./ui/Popover";
import { useQuiet, WindowFooter } from "./ui/Window";
import { c } from "./theme";
import { PreSpeedFlyout } from "./downloadwindow";
import { useIsMobile } from "./responsive";


const useStyles = makeStyles({
  open: { backgroundColor: c.segmentOn },
});

// ---------------------------------------------------------------- Speed before the download starts

/** The limit picked in the Speed flyout before the download exists. The flyout is another window, so it's kept in
 *  localStorage under the start window's id and applied when the download is added. */
export interface PreSpeed {
  on: boolean;
  limit: number;
  remember: boolean;
  host: string;
}
const speedKey = (id: string) => `windm-pre-speed-${id}`;
export function readPreSpeed(id: string): PreSpeed | null {
  try {
    const v = localStorage.getItem(speedKey(id));
    return v ? (JSON.parse(v) as PreSpeed) : null;
  } catch {
    return null;
  }
}
export function writePreSpeed(id: string, v: PreSpeed) {
  try {
    localStorage.setItem(speedKey(id), JSON.stringify(v));
  } catch {
    /* this window only */
  }
}
/** Give the new downloads the limit picked in Speed ▾ (and remember it for the site when asked). */
export async function applyPreSpeed(id: string, taskIds: string[]) {
  const p = readPreSpeed(id);
  try {
    localStorage.removeItem(speedKey(id));
  } catch {
    /* gone with the window */
  }
  if (!p || (!p.on && !p.remember)) return;
  for (const t of taskIds) {
    await api
      .setTaskOptions(t, { speedLimitKbps: p.on ? p.limit : 0, rememberForSite: p.remember, openWhenDone: false, revealWhenDone: false, shutdownWhenDone: false })
      .catch(() => {});
  }
}

function SpeedButton({ id, url, inApp, appLimitKbps = 0 }: { id: string; url: string; inApp?: boolean; appLimitKbps?: number }) {
  const s = useStyles();
  void inApp;
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (o) writePreSpeed(id, { on: false, limit: 512, remember: false, ...readPreSpeed(id), host: hostOf(url) ?? "" });
        setOpen(o);
      }}
    >
      <PopoverTrigger>
        <Button ref={btn} data-flyout-button="" className={mergeClasses(open && s.open)} icon={<I.Speed size={14} />}>
          Speed{open ? <I.ChevronUp size={12} /> : <I.ChevronDown size={12} />}
        </Button>
      </PopoverTrigger>
      <PopoverSurface className="p-0 overflow-hidden max-w-[calc(100vw-16px)]">
        <PreSpeedFlyout id={id} appLimitKbps={appLimitKbps} />
      </PopoverSurface>
    </Popover>
  );
}

// ---------------------------------------------------------------- the footer

/** `id`: the start window's id (Speed ▾ keeps its choice under it); no `id` = no Speed button (torrents). */
export function StartFooter({
  id,
  url,
  busy,
  ready = true,
  startLabel,
  inApp,
  appLimitKbps,
  onCancel,
  onStart,
}: {
  id?: string;
  url?: string;
  busy: boolean;
  ready?: boolean;
  startLabel?: ReactNode;
  inApp?: boolean;
  appLimitKbps?: number;
  onCancel: () => void;
  onStart: () => void;
}) {
  const quiet = useQuiet();
  const mobile = useIsMobile();
  // Cancel on the left; Speed and the download button together on the right, on one row (owner, 2026-12-11). On a
  // phone the button says "Download" so all three fit at 360 px.
  return (
    <WindowFooter>
      <Button look="subtle" className={quiet} disabled={busy} onClick={onCancel}>
        Cancel
      </Button>
      <Grow />
      <span style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        {id && <SpeedButton id={id} url={url ?? ""} inApp={inApp} appLimitKbps={appLimitKbps} />}
        <Button look="primary" disabled={busy || !ready} icon={<I.Download size={14} />} onClick={onStart}>
          {startLabel ?? (mobile ? "Download" : "Start download")}
        </Button>
      </span>
    </WindowFooter>
  );
}
