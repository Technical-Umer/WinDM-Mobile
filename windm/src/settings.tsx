// Settings pop-up, final design (owner approved 2026-11-29, Figma "Settings — final (owner's colors)",
// (design reference) docs/plans/settings-final.md).
// Sidebar: search, then three groups of pages split by a line (no group headings). Pages of cards; a few rows open a
// page of their own (‹ back). Search (frame 13) lists matching rows from every page, grouped by page; › jumps there.
// Every row's words live in ROWS below, so the page and the search can't say different things.
// Built in rounds (docs/plans/settings-build-plan.md): a row shows up only in the round that makes it work.
import { c } from "./theme";
import { TOUR_EVENT } from "./tour";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Slider } from "@fluentui/react-components";
import { getVersion } from "@tauri-apps/api/app";
import { Spinner } from "./ui/Spinner";
import { Switch } from "./ui/Toggles";
import { api, AppState, Settings } from "./api";
import { listen } from "@tauri-apps/api/event";
import { pickFolder } from "./pages";
import { ColorField, Field, NumberField, Option, Select } from "./ui/Field";
import { I } from "./icons";
import { SideDivider, SideItem, SideNav } from "./sidebar";
import { Button } from "./ui/Button";
import { Group, PageTitle, Pane, Row, Sub } from "./ui/Pane";
import { setSound, setSoundGroup, SOUND_GROUPS, soundGroupOn, soundOn, type SoundGroup } from "./sound";
import { SiteList } from "./sitesskip";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { ask, notify } from "./ui/Toast";
import { useNarrower } from "./page";
import { useIsMobile } from "./responsive";

type PageId = "general" | "appearance" | "notifications" | "downloads" | "speed" | "torrents" | "advanced" | "about";
type SubId = "notifications" | "sounds";
const PAGES: { id: PageId; label: string; icon: JSX.Element }[][] = [
  [
    { id: "general", label: "General", icon: <I.PageGeneral size={16} /> },
    { id: "appearance", label: "Appearance", icon: <I.PageAppearance /> },
    { id: "notifications", label: "Notifications & sounds", icon: <I.PageNotifications /> },
  ],
  [
    { id: "downloads", label: "Downloads", icon: <I.PageDownloads size={16} /> },
    { id: "speed", label: "Speed", icon: <I.PageSpeed /> },
    { id: "torrents", label: "Torrents", icon: <I.PageTorrents /> },
  ],
  [
    { id: "advanced", label: "Advanced", icon: <I.PageAdvanced size={16} /> },
    { id: "about", label: "About & privacy", icon: <I.PageAbout /> },
  ],
];
const ALL_PAGES = PAGES.flat();
const pageLabel = (id: PageId) => ALL_PAGES.find((p) => p.id === id)?.label ?? id;
// Older links into Settings (App.tsx's "open Settings at …") still land somewhere sensible.
const OLD_PAGES: Record<string, PageId> = { after: "downloads", video: "general", browser: "general", shortcuts: "general" };

/** Every row's words and where it lives (page, sub-page). The search reads this list. */
/** `words`: more words the search finds it by. */
type RowText = { page: PageId; sub?: SubId; title: string; desc?: string; words?: string };
const ROWS = {
  // General
  version: { page: "general", title: "WinDM", desc: "This app's version", words: "update version" },
  folder: { page: "general", title: "Download folder", desc: "Where your downloads are saved" },
  exists: { page: "general", title: "If a file already exists", desc: "A file with the same name is already there" },
  clipboard: { page: "general", title: "Offer to download copied links", desc: "Copy a download link anywhere. WinDM asks if you want it" },
  // Appearance
  theme: { page: "appearance", title: "Theme", desc: "Dark, Light, or your own colors", words: "colour mode custom" },
  accent: { page: "appearance", title: "Accent color", desc: "Buttons, switches and highlights" },
  background: { page: "appearance", title: "Background color" },
  contrast: { page: "appearance", title: "Contrast", desc: "How much cards stand out" },
  size: { page: "appearance", title: "Size", desc: "Makes text and buttons bigger", words: "zoom scale large" },
  // Notifications & sounds
  notifyWindows: { page: "notifications", title: "Notifications", desc: "For downloads and torrents, while WinDM isn't on screen", words: "toast alert" },
  chooseNotify: { page: "notifications", title: "Choose notifications", desc: "Finished, failed and more" },
  notifyFinished: { page: "notifications", sub: "notifications", title: "Download finished" },
  notifyFailed: { page: "notifications", sub: "notifications", title: "Download failed" },
  notifyTorrent: { page: "notifications", sub: "notifications", title: "Torrent finished" },
  sounds: { page: "notifications", title: "Sounds", desc: "Short sounds for taps and finished downloads" },
  chooseSounds: { page: "notifications", title: "Choose sounds", desc: "Clicks, switches, finished and more" },
  ...Object.fromEntries(SOUND_GROUPS.map((g) => [`sound-${g.id}`, { page: "notifications", sub: "sounds", title: g.title, desc: g.desc || undefined }])),
  // Downloads
  maxConcurrent: { page: "downloads", title: "Downloads at once", desc: "Others wait their turn", words: "limit same time parallel" },
  connections: { page: "downloads", title: "Connections per file", desc: "More is often faster. Too many can get you blocked", words: "parts segments threads" },
  perServer: { page: "downloads", title: "Connections per server", desc: "Shared by all downloads from one site. Lowered by itself for sites that refuse more", words: "site host limit parts threads" },
  showWindow: { page: "downloads", title: "Show the download window", desc: "When a download starts" },
  showComplete: { page: "downloads", title: "Show “Download complete”", desc: "When a download finishes" },
  retry: { page: "downloads", title: "Keep trying for", desc: "Then the download pauses" },
  serverWait: { page: "downloads", title: "Wait for a server", desc: "Then try again", words: "timeout" },
  unzip: { page: "downloads", title: "Unzip archives", desc: "Puts zip, 7z and rar files into a folder", words: "extract" },
  removeFinished: { page: "downloads", title: "Remove from the list", desc: "The file stays on your device", words: "clean finished" },
  allDone: { page: "downloads", title: "When all downloads finish", words: "close" },
  // Speed
  downLimit: { page: "speed", title: "Download limit", desc: "0 = no limit", words: "speed bandwidth kb mb" },
  upLimit: { page: "speed", title: "Upload limit", desc: "For torrents · 0 = no limit" },
  altNow: { page: "speed", title: "Use slower speed now", desc: "Until you turn it off", words: "limit" },
  altDown: { page: "speed", title: "Slower download" },
  altUp: { page: "speed", title: "Slower upload" },
  // Torrents
  seedAfter: { page: "torrents", title: "Then", desc: "Sharing helps others download it", words: "seeding seed torrent finishes" },
  seedRatio: { page: "torrents", title: "Stop sharing at ratio", desc: "1 = you shared as much as you got" },
  seedTime: { page: "torrents", title: "Stop sharing after" },
  port: { page: "torrents", title: "Fixed port", desc: "For a port you opened on your router yourself · after a restart", words: "listen listening port router" },
  upnp: { page: "torrents", title: "UPnP", desc: "Opens a port on your router so more people can connect · after a restart", words: "router port" },
  utp: { page: "torrents", title: "uTP", desc: "Another way to connect that many people use · after a restart", words: "utp udp protocol" },
  dht: { page: "torrents", title: "DHT", desc: "Finds people without a tracker. Most magnet links need it · after a restart", words: "dht peers magnet" },
  lsd: { page: "torrents", title: "Local peers", desc: "Finds people on your own network · after a restart", words: "lsd local network lan" },
  peerLimit: { page: "torrents", title: "Connections per torrent", desc: "How many people one torrent talks to at once · after a restart", words: "peers connections limit" },
  trackers: { page: "torrents", title: "Public tracker lists", desc: "Finds more people to download from", words: "peers seeds" },
  // Advanced
  clipboardIgnore: { page: "general", title: "Copied links to ignore", desc: "Links from these sites are never offered", words: "clipboard skip block" },
  proxy: { page: "advanced", title: "Proxy", desc: "Most people don't need one", words: "socks http network" },
  proxyUser: { page: "advanced", title: "Proxy user name", desc: "Only if your proxy asks for a login", words: "proxy login password" },
  proxyPassword: { page: "advanced", title: "Proxy password", desc: "Kept encrypted on this device, not in WinDM's settings", words: "proxy login" },
  browserData: { page: "advanced", title: "Browser data", desc: "WinDM's browser keeps cookies (so sites keep you signed in), a page cache and site storage, only on this phone. It keeps no list of visited pages", words: "browser cookies cache history clear privacy" },
  gofile: { page: "advanced", title: "GoFile account token", desc: "For GoFile premium accounts: GoFile lets only those download through apps. From gofile.io › My profile. Kept encrypted on this device", words: "gofile token premium file host api" },
  userAgent: { page: "advanced", title: "Browser name", desc: "What WinDM tells servers it is", words: "user agent ua edge chrome firefox" },
  rpc: { page: "advanced", title: "Let other apps send downloads", desc: "For apps made for aria2. Only apps on this device can", words: "aria2 rpc api json ariang" },
  rpcPort: { page: "advanced", title: "Port", desc: "aria2's own port is 6800", words: "aria2 rpc" },
  rpcSecret: { page: "advanced", title: "Secret code", desc: "Other apps must use it (aria2 calls it \"secret token\")", words: "aria2 rpc token" },
  logFile: { page: "advanced", title: "Log file", desc: "Helps find problems. Only site names are saved", words: "debug log" },
  exportSettings: { page: "advanced", title: "Export settings", desc: "Save your settings to a file", words: "backup" },
  importSettings: { page: "advanced", title: "Import settings", desc: "Load settings from a file", words: "backup restore" },
  resetSettings: { page: "advanced", title: "Reset all settings", desc: "Your downloads stay", words: "default" },
  // About & privacy
  about: { page: "about", title: "WinDM", desc: "A download manager for Android" },
  tour: { page: "about", title: "Welcome tour", desc: "A quick look at the main parts of WinDM", words: "guide help intro onboarding tutorial" },
  accounts: { page: "about", title: "No accounts", desc: "WinDM never asks you to sign in" },
  cookies: { page: "about", title: "Your data stays on this phone", desc: "Downloads, settings and saved passwords are kept only in WinDM, passwords encrypted" },
} as Record<string, RowText>;

/** The window's own choices kept on this PC (sounds, animated icons, top bar buttons, shortcuts, speed units): every
 *  "windm-" key in localStorage. Export puts them in the file; Import and Reset put them back / clear them. */
function localChoices() {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith("windm-")) out[k] = localStorage.getItem(k) ?? "";
  }
  return out;
}
function putLocalChoices(local: Record<string, string> | null) {
  for (const k of Object.keys(localChoices())) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(local ?? {})) if (k.startsWith("windm-") && typeof v === "string") localStorage.setItem(k, v);
}

/** A row from ROWS (its words), with the control on its right. */
function R({ id, desc, title, children, onClick, icon, dim }: { id: string; desc?: string; title?: string; children?: ReactNode; onClick?: () => void; icon?: ReactNode; dim?: boolean }) {
  return (
    <Row id={id} title={title ?? ROWS[id].title} desc={desc ?? ROWS[id].desc} onClick={onClick} icon={icon} dim={dim}>
      {children}
    </Row>
  );
}

// Owner (v1.9.9 test): these five names in this order; the stored values stay system / dark / light / glass / custom.
// Dark, Light and Custom only (owner, 2026-12-27: no Frosted, no System). An older "glass" shows as Dark, "system" as
// what the phone uses, until another is picked.
const themes: Record<"dark" | "light" | "custom", string> = { dark: "Dark", light: "Light", custom: "Custom" };
const shownTheme = (t: Settings["theme"]): keyof typeof themes =>
  t === "light" || t === "custom" ? t : t === "system" && !window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "light" : "dark";
const existsLabels: Record<Settings["onFileExists"], string> = { ask: "Ask me", rename: "Rename the new file", overwrite: "Replace the old file", skip: "Skip the download" };
const proxyLabels: Record<Settings["proxyMode"], string> = { system: "Use system setting", none: "No proxy", custom: "My own proxy" };
/** aria2's secret code: made here so the page shows it at once (32 random hex characters). */
const newCode = () => crypto.randomUUID().replace(/-/g, "");
const uaLabels = { windm: "WinDM", edge: "Microsoft Edge", chrome: "Google Chrome", firefox: "Firefox", custom: "My own" };
type UaPreset = keyof typeof uaLabels;
const seedLabels: Record<Settings["seedAfter"], string> = { seed: "Keep sharing", stop: "Stop sharing" };
// Owner, 2026-11-30: Large 112 %, Larger 125 %.
const sizeLabels: Record<"100" | "112" | "125", string> = { "100": "Normal", "112": "Large", "125": "Larger" };
// A phone can't be put to sleep or shut down by an app: Do nothing or Close WinDM.
const allDoneLabels: Record<"nothing" | "exit", string> = { nothing: "Do nothing", exit: "Close WinDM" };
// Owner: "do what you think is best"; finished downloads only.
const removeLabels: Record<Settings["removeFinished"], string> = { never: "Never", now: "Right away", day: "After a day", week: "After a week" };
const NOTIFY = ["notifyFinished", "notifyFailed", "notifyTorrent"] as const;

export function SettingsPopup({ state, save, refresh, onClose, initialPage }: { state: AppState; save: (s: Settings) => void; refresh: () => void; onClose: () => void; initialPage?: string }) {
  const st = state.settings;
  const known = (p?: string): PageId | undefined => (p && OLD_PAGES[p]) || (ALL_PAGES.some((x) => x.id === p) ? (p as PageId) : undefined);
  const visiblePages = PAGES;
  const [page, setPage] = useState<PageId>(() => known(initialPage) ?? "general");
  const [sub, setSub] = useState<SubId | null>(null);
  useEffect(() => {
    const p = known(initialPage);
    if (p) (setPage(p), setSub(null));
  }, [initialPage]);
  const [query, setQuery] = useState("");
  // The pages visited, for Back one step at a time (owner, 2026-12-27: Back closed all of Settings).
  const [history, setHistory] = useState<PageId[]>([]);
  const openPage = (p: PageId) => {
    if (p !== page) setHistory((h) => [...h, page]);
    setPage(p);
    setSub(null);
  };
  /** Android Back inside Settings: the search, then a sub-page, then the page before; false = close Settings. */
  const stepBack = () => {
    if (query) {
      setQuery("");
      return true;
    }
    if (sub) {
      setSub(null);
      return true;
    }
    const prev = history[history.length - 1];
    if (prev) {
      setHistory((h) => h.slice(0, -1));
      setPage(prev);
      return true;
    }
    return false;
  };
  const [jumpTo, setJumpTo] = useState<string | null>(null);
  const [version, setVersion] = useState("");
  useEffect(() => {
    getVersion().then(setVersion, () => {});
  }, []);
  const [dir, setDir] = useState(st.downloadDir);
  const [proxy, setProxy] = useState(st.proxyUrl);
  // Round H: proxy login (kept encrypted; the password is never read back), browser name, aria2.
  const [proxyUser, setProxyUser] = useState("");
  const [proxyPass, setProxyPass] = useState("");
  const [passSaved, setPassSaved] = useState(false);
  const [loginNote, setLoginNote] = useState("");
  const [uaText, setUaText] = useState(st.userAgentCustom ?? "");
  const [rpcNote, setRpcNote] = useState("");
  // GoFile account token (links.rs): never read back, only whether one is saved.
  const [gofileText, setGofileText] = useState("");
  const [gofileSaved, setGofileSaved] = useState(false);
  const [gofileNote, setGofileNote] = useState("");
  const [browserNote, setBrowserNote] = useState("");
  useEffect(() => {
    if (page !== "advanced") return;
    api.proxyLogin().then((v) => {
      setProxyUser(v?.[0] ?? "");
      setPassSaved(!!v?.[1]);
    }, () => {});
    api.gofileToken().then(setGofileSaved, () => {});
  }, [page]);
  const saveGofile = (token: string) =>
    api.setGofileToken(token.trim()).then(
      () => {
        setGofileSaved(!!token.trim());
        setGofileText("");
        setGofileNote(token.trim() ? "Saved" : "Removed");
      },
      (e) => setGofileNote(String(e)),
    );
  useEffect(() => {
    if (page !== "advanced" || !st.rpcEnabled) return setRpcNote("");
    const t = setTimeout(() => api.rpcState().then(setRpcNote, () => {}), 400); // after the server (re)started
    return () => clearTimeout(t);
  }, [page, st.rpcEnabled, st.rpcPort, st.rpcSecret]);
  const saveLogin = () =>
    api.setProxyLogin(proxyUser.trim(), proxyPass).then(
      () => {
        setPassSaved(!!proxyUser.trim() && (passSaved || !!proxyPass));
        setProxyPass("");
        setLoginNote(proxyUser.trim() ? "Saved" : "Removed");
      },
      (e) => setLoginNote(String(e)),
    );
  const [sounds, setSounds] = useState(soundOn);
  const [groups, setGroups] = useState(() => Object.fromEntries(SOUND_GROUPS.map((g) => [g.id, soundGroupOn(g.id)])) as Record<SoundGroup, boolean>);
  const content = useRef<HTMLDivElement>(null);
  const [backupNote, setBackupNote] = useState("");
  // Narrow window: the ☰ list covers the page, so the search box sits above the page there (results stay visible).
  const isMobile = useIsMobile(state.platform);
  const narrow = useNarrower(640);
  const compact = isMobile || narrow;
  const set = (change: Partial<Settings>) => save({ ...st, ...change });
  // A typed download folder: on Android checked first (only Download and its folders can be written); a refused
  // one goes back to the current folder with the reason.
  const takeDir = (d: string) => {
    if (d === st.downloadDir) return;
    api
      .checkFolder(d)
      .then(() => set({ downloadDir: d }))
      .catch((e) => {
        setDir(st.downloadDir);
        notify.error("Can't use this folder", String(e));
      });
  };

  // After a search result is picked: scroll its row into view and light it up briefly.
  useEffect(() => {
    if (!jumpTo) return;
    const el = content.current?.querySelector<HTMLElement>(`[data-setting="${jumpTo}"]`);
    setJumpTo(null);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.animate([{ backgroundColor: c.selected }, { backgroundColor: "transparent" }], { duration: 1400, easing: "ease-out" });
  }, [jumpTo, page, sub]);
  const go = (id: string) => {
    const r = ROWS[id];
    setQuery("");
    if (r.page !== page) setHistory((h) => [...h, page]);
    setPage(r.page);
    setSub(r.sub ?? null);
    setJumpTo(id);
  };

  // Switch with "On" / "Off" on its right (Figma).
  const sw = (on: boolean, change: (v: boolean) => Partial<Settings>) => (
    <Switch label={on ? "On" : "Off"} labelPosition="after" checked={on} onChange={(_, d) => set(change(d.checked))} />
  );
  const localSw = (on: boolean, change: (v: boolean) => void, disabled = false) => <Switch label={on ? "On" : "Off"} labelPosition="after" checked={on} disabled={disabled} onChange={(_, d) => change(d.checked)} />;
  // The unit sits right after its number box (owner, 2026-11-28).
  const num = (value: number, min: number, max: number, change: (v: number) => Partial<Settings>, width = 96, step = 1, unit?: string) => {
    const box = (
      <NumberField
        style={{ width }}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(_, d) => {
          const v = d.value ?? Number(d.displayValue);
          if (Number.isFinite(v)) set(change(Math.min(max, Math.max(min, v))));
        }}
      />
    );
    return unit ? (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        {box}
        <span style={{ color: c.text2, fontSize: 12, lineHeight: "16px", whiteSpace: "nowrap" }}>{unit}</span>
      </span>
    ) : (
      box
    );
  };
  const select = <K extends string>(labels: Record<K, string>, value: K, change: (v: K) => Partial<Settings>, width = 160, inlineOnCompact = false) => (
    <Select
      style={{
        minWidth: compact ? (inlineOnCompact ? 120 : 0) : width,
        width: compact && !inlineOnCompact ? "100%" : undefined,
        maxWidth: "100%",
      }}
      value={labels[value]}
      selectedOptions={[value]}
      onOptionSelect={(_, d) => d.optionValue && set(change(d.optionValue as K))}
    >
      {(Object.keys(labels) as K[]).map((k) => (
        <Option key={k} value={k}>
          {labels[k]}
        </Option>
      ))}
    </Select>
  );
  /** Right side of a row that opens a page of its own: a short status, then › (a real button, so Tab + Enter work). */
  const opens = (note: string, to: SubId, label: string) => (
    // Design: the status in small grey text before the ›.
    <Button look="subtle" style={{ color: c.text2, fontSize: 13, fontWeight: 400, minWidth: 0 }} icon={<I.ChevronRight size={16} />} iconPosition="after" aria-label={`${label}: ${note}`} onClick={(e) => (e.stopPropagation(), setSub(to))}>
      {note}
    </Button>
  );
  const custom = st.theme === "custom";
  const contrastValue = st.customContrast ?? 30;
  const soundsOn = SOUND_GROUPS.filter((g) => groups[g.id]).length;
  const versionTitle = version ? `WinDM ${version}` : "WinDM";

  const pages: Record<PageId, JSX.Element> = {
    general: (
      <>
        <PageTitle>General</PageTitle>
        <Group>
          {/* The Help row (its page "comes later") is gone until there is a help page (adb test 2026-12-11). */}
          <R id="version" title={versionTitle} />
        </Group>
        <Sub card>Downloads</Sub>
        <Group>
          <R id="folder" desc="Download or Documents, or a folder inside them">
            <Field
              style={{ width: compact ? "100%" : 240, flex: compact ? "1 1 180px" : undefined, maxWidth: "100%" }}
              value={dir}
              onChange={(_, d) => setDir(d.value)}
              onBlur={() => dir.trim() && takeDir(dir.trim())}
              onKeyDown={(e) => {
                if (e.key === "Enter" && dir.trim()) takeDir(dir.trim());
              }}
            />
            <Button
              icon={<I.Folder size={16} />}
              onClick={async () => {
                const d = await pickFolder(dir);
                if (d) {
                  setDir(d);
                  set({ downloadDir: d });
                }
              }}
            >
              Browse
            </Button>
          </R>
          <R id="exists">{select(existsLabels, st.onFileExists ?? "ask", (v) => ({ onFileExists: v }), 200)}</R>
          <R id="clipboard">{sw(st.clipboardWatch, (v) => ({ clipboardWatch: v }))}</R>
        </Group>
        {st.clipboardWatch && (
          <>
            <Sub card>Copied links to ignore</Sub>
            <SiteList id="clipboardIgnore" note="Links from these sites are never offered" label="Copied links to ignore" sites={st.clipboardIgnore ?? []} onChange={(v) => set({ clipboardIgnore: v })} />
          </>
        )}
      </>
    ),
    appearance: (
      <>
        <PageTitle>Appearance</PageTitle>
        <Group>
          <R id="theme">{select(themes, shownTheme(st.theme), (v) => ({ theme: v }), 180)}</R>
          {/* Custom (owner, 2026-11-27): accent + background + contrast make every color (theme.ts customTheme). */}
          {custom && (
            <R id="accent">
              <ColorField label="Accent color" value={st.customAccent || "#575AC6"} onChange={(v) => set({ customAccent: v })} />
            </R>
          )}
          {custom && (
            <R id="background">
              <ColorField label="Background color" value={st.customBackground || "#191A22"} onChange={(v) => set({ customBackground: v })} />
            </R>
          )}
          {custom && (
            <R id="contrast">
              <Slider style={{ width: compact ? "100%" : 200, minWidth: compact ? 140 : undefined, flex: compact ? "1 1 140px" : undefined, maxWidth: "100%" }} min={0} max={100} value={contrastValue} aria-label="Contrast" onChange={(_, d) => set({ customContrast: d.value })} />
              <span style={{ width: 24, textAlign: "right" }}>{contrastValue}</span>
            </R>
          )}
        </Group>
        <Sub card>Text</Sub>
        <Group>
          <R id="size">{select(sizeLabels, String(st.uiSize ?? 100) as keyof typeof sizeLabels, (v) => ({ uiSize: Number(v) }), 140)}</R>
        </Group>
      </>
    ),
    notifications: (
      <>
        <PageTitle>Notifications & sounds</PageTitle>
        <Sub card>Notifications</Sub>
        <Group>
          <R id="notifyWindows">
            {sw(st.notifyWindows, (v) => ({ notifyWindows: v }))}
          </R>
          <R id="chooseNotify" onClick={() => setSub("notifications")}>
            {opens(`${NOTIFY.filter((k) => st[k]).length} on`, "notifications", ROWS.chooseNotify.title)}
          </R>
        </Group>
        <Sub card>Sounds</Sub>
        <Group>
          <R id="sounds">{localSw(sounds, (v) => (setSound(v), setSounds(v)))}</R>
          <R id="chooseSounds" onClick={() => setSub("sounds")}>
            {opens(`${soundsOn} on`, "sounds", ROWS.chooseSounds.title)}
          </R>
        </Group>
      </>
    ),
    downloads: (
      <>
        <PageTitle>Downloads</PageTitle>
        <Group>
          {/* One limit for files, videos, music and torrents (owner, 2026-11-28, docs/plans/limit-dialog.md). */}
          <R id="maxConcurrent">{num(st.maxConcurrent, 1, 50, (v) => ({ maxConcurrent: v }))}</R>
          <R id="connections">{num(st.connections, 1, 32, (v) => ({ connections: v }))}</R>
          <R id="perServer">{num(st.connectionsPerServer ?? 16, 1, 64, (v) => ({ connectionsPerServer: v }))}</R>
        </Group>
        <Sub card>Download windows</Sub>
        <Group>
          <R id="showWindow">{sw(st.showDownloadWindow, (v) => ({ showDownloadWindow: v }))}</R>
          <R id="showComplete">{sw(st.showCompleteWindow, (v) => ({ showCompleteWindow: v }))}</R>
        </Group>
        <Sub card>If the internet drops</Sub>
        <Group>
          <R id="retry">{num(st.retryMinutes, 1, 60, (v) => ({ retryMinutes: v }), 96, 1, "minutes")}</R>
          <R id="serverWait">{num(st.serverWaitSecs ?? 30, 5, 600, (v) => ({ serverWaitSecs: v }), 96, 5, "seconds")}</R>
        </Group>
        <Sub card>When downloads finish</Sub>
        <Group>
          <R id="unzip">{sw(st.extractArchives, (v) => ({ extractArchives: v }))}</R>
          <R id="removeFinished">
            {select(removeLabels, st.removeFinished ?? "never", (v) => ({ removeFinished: v }), 150)}
          </R>
          <R id="allDone">{select(allDoneLabels, st.allDoneAction === "exit" ? "exit" : "nothing", (v) => ({ allDoneAction: v }), 150)}</R>
        </Group>
      </>
    ),
    speed: (
      <>
        <PageTitle>Speed</PageTitle>
        <Group>
          <R id="downLimit">
            <SpeedField id="down" kbps={st.speedLimitKbps} min={0} onChange={(v) => set({ speedLimitKbps: v })} />
          </R>
          <R id="upLimit">
            <SpeedField id="up" kbps={st.uploadLimitKbps} min={0} onChange={(v) => set({ uploadLimitKbps: v })} />
          </R>
        </Group>
        <Sub card>Slower speed</Sub>
        <Group>
          <R id="altNow">{sw(st.altEnabled, (v) => ({ altEnabled: v }))}</R>
          <R id="altDown">
            <SpeedField id="altDown" kbps={st.altDownKbps} min={1} onChange={(v) => set({ altDownKbps: v })} />
          </R>
          <R id="altUp">
            <SpeedField id="altUp" kbps={st.altUpKbps} min={1} onChange={(v) => set({ altUpKbps: v })} />
          </R>
        </Group>
      </>
    ),
    torrents: (
      <>
        <PageTitle>Torrents</PageTitle>
        <Sub card>When a torrent finishes</Sub>
        <Group>
          <R id="seedAfter">{select(seedLabels, st.seedAfter, (v) => ({ seedAfter: v }))}</R>
          <R id="seedRatio">
            <Switch checked={st.seedRatioEnabled} aria-label={ROWS.seedRatio.title} onChange={(_, d) => set({ seedRatioEnabled: d.checked })} />
            {num(st.seedRatio, 0.1, 100, (v) => ({ seedRatio: v }), 96, 0.1)}
          </R>
          <R id="seedTime">
            <Switch checked={st.seedTimeEnabled} aria-label={ROWS.seedTime.title} onChange={(_, d) => set({ seedTimeEnabled: d.checked })} />
            {/* Stored in minutes; the design shows hours. */}
            {num(Math.round(st.seedMinutes / 6) / 10, 0.5, 1666, (v) => ({ seedMinutes: Math.round(v * 60) }), 96, 0.5, "hours")}
          </R>
        </Group>
        <Sub card>Connection</Sub>
        <Group>
          <R id="port">
            <Switch checked={st.torrentFixedPort ?? false} aria-label={ROWS.port.title} onChange={(_, d) => set({ torrentFixedPort: d.checked })} />
            {num(st.torrentPort ?? 6881, 1024, 65535, (v) => ({ torrentPort: Math.round(v) }), 96)}
          </R>
          <R id="upnp">{sw(st.upnp ?? true, (v) => ({ upnp: v }))}</R>
          <R id="utp">{sw(st.torrentUtp ?? true, (v) => ({ torrentUtp: v }))}</R>
          <R id="dht">{sw(st.torrentDht ?? true, (v) => ({ torrentDht: v }))}</R>
          <R id="lsd">{sw(st.torrentLsd ?? true, (v) => ({ torrentLsd: v }))}</R>
          <R id="trackers">{sw(st.publicTrackers, (v) => ({ publicTrackers: v }))}</R>
          <R id="peerLimit">{num(st.torrentPeerLimit ?? 500, 10, 2000, (v) => ({ torrentPeerLimit: Math.round(v) }), 96, 10)}</R>
        </Group>
      </>
    ),
    advanced: (
      <>
        <PageTitle>Advanced</PageTitle>
        <Group>
          <R id="proxy" desc={st.proxyMode === "custom" ? "Like http://127.0.0.1:8080 or socks5://127.0.0.1:1080" : undefined}>
            {st.proxyMode === "custom" && <Field style={{ width: compact ? "100%" : 200, maxWidth: "100%" }} value={proxy} placeholder="http://host:port" onChange={(_, d) => setProxy(d.value)} onBlur={() => set({ proxyUrl: proxy.trim() })} />}
            {select(proxyLabels, st.proxyMode, (v) => ({ proxyMode: v }), 190)}
          </R>
          {st.proxyMode === "custom" && (
            <>
              <R id="proxyUser">
                <Field style={{ width: compact ? "100%" : 200, maxWidth: "100%" }} value={proxyUser} autoComplete="off" onChange={(_, d) => setProxyUser(d.value)} />
              </R>
              <R id="proxyPassword" desc={loginNote || undefined}>
                <Field
                  style={{ width: compact ? "100%" : 200, flex: compact ? "1 1 160px" : undefined, maxWidth: "100%" }}
                  type="password"
                  value={proxyPass}
                  placeholder={passSaved ? "Saved. Type to change" : ""}
                  autoComplete="off"
                  onChange={(_, d) => setProxyPass(d.value)}
                  onKeyDown={(e) => e.key === "Enter" && saveLogin()}
                />
                <Button onClick={saveLogin}>Save</Button>
              </R>
            </>
          )}
          <R id="browserData" desc={browserNote || undefined}>
            <Button onClick={() => api.clearBrowserData().then(() => setBrowserNote("Cleared: cookies, cache and site storage"), (e) => setBrowserNote(String(e)))}>Clear</Button>
          </R>
          <R id="gofile" desc={gofileNote || undefined}>
            <Field
              style={{ width: compact ? "100%" : 200, flex: compact ? "1 1 160px" : undefined, maxWidth: "100%" }}
              type="password"
              value={gofileText}
              placeholder={gofileSaved ? "Saved. Type to change" : "Account token"}
              autoComplete="off"
              onChange={(_, d) => setGofileText(d.value)}
              onKeyDown={(e) => e.key === "Enter" && saveGofile(gofileText)}
            />
            <Button disabled={!gofileText.trim()} onClick={() => saveGofile(gofileText)}>
              Save
            </Button>
            {gofileSaved && <Button onClick={() => saveGofile("")}>Remove</Button>}
          </R>
          <R id="userAgent" desc={st.userAgent === "custom" ? "Type the whole browser name, like Mozilla/5.0 …" : undefined}>
            {st.userAgent === "custom" && <Field style={{ width: compact ? "100%" : 200, maxWidth: "100%" }} value={uaText} placeholder="Mozilla/5.0 …" onChange={(_, d) => setUaText(d.value)} onBlur={() => set({ userAgentCustom: uaText.trim() })} />}
            {select(uaLabels, ((st.userAgent ?? "windm") in uaLabels ? st.userAgent : "windm") as UaPreset, (v) => ({ userAgent: v }), 170)}
          </R>
        </Group>
        <Sub card>Other apps</Sub>
        <Group>
          <R id="rpc" desc={rpcNote || undefined}>{sw(st.rpcEnabled ?? false, (v) => ({ rpcEnabled: v, ...(v && !st.rpcSecret ? { rpcSecret: newCode() } : {}) }))}</R>
          {st.rpcEnabled && (
            <>
              <R id="rpcPort">{num(st.rpcPort ?? 6800, 1024, 65535, (v) => ({ rpcPort: Math.round(v) }), 110)}</R>
              <R id="rpcSecret">
                <Field style={{ width: compact ? "100%" : 200, maxWidth: "100%" }} value={st.rpcSecret ?? ""} readOnly aria-label="Secret code" />
                <Button onClick={() => navigator.clipboard.writeText(st.rpcSecret ?? "").catch(() => {})}>Copy</Button>
                <Button onClick={() => set({ rpcSecret: newCode() })}>New code</Button>
              </R>
            </>
          )}
        </Group>
        <Sub card>Tools</Sub>
        <Group>
          <R id="logFile">
            <Button onClick={() => api.openLogFolder()}>Open folder</Button>
          </R>
        </Group>
        <Sub card>Backup</Sub>
        <Group>
          <R id="exportSettings" desc={backupNote || undefined}>
            <Button
              onClick={async () => {
                const path = await saveDialog({ defaultPath: "WinDM settings.json", filters: [{ name: "WinDM settings", extensions: ["json"] }] });
                if (!path) return;
                api.exportSettings(path, localChoices()).then(() => setBackupNote("Saved"), (e) => setBackupNote(String(e)));
              }}
            >
              Export
            </Button>
          </R>
          <R id="importSettings">
            <Button
              onClick={async () => {
                const path = await openDialog({ multiple: false, filters: [{ name: "WinDM settings", extensions: ["json"] }] });
                if (typeof path !== "string") return;
                try {
                  const local = await api.importSettings(path);
                  putLocalChoices(local);
                  location.reload(); // sounds, icons and shortcuts are read when the window starts
                } catch (e) {
                  setBackupNote(String(e));
                }
              }}
            >
              Import
            </Button>
          </R>
          <R id="resetSettings">
            <Button
              onClick={() =>
                ask({
                  id: "reset-settings",
                  title: "Reset all settings?",
                  description: "Every setting goes back to how WinDM comes. Your downloads and your download folder stay.",
                  action: {
                    label: "Reset",
                    onClick: () =>
                      api.resetSettings().then(() => {
                        putLocalChoices({});
                        location.reload();
                      }),
                  },
                  timeout: 15000,
                  onClose: () => {},
                })
              }
            >
              Reset
            </Button>
          </R>
        </Group>
      </>
    ),
    about: (
      <>
        <PageTitle>About & privacy</PageTitle>
        <Group>
          <R id="about" title={versionTitle} />
          <R id="tour">
            <Button
              onClick={() => {
                onClose();
                window.dispatchEvent(new Event(TOUR_EVENT));
              }}
            >
              Show
            </Button>
          </R>
        </Group>
        <Sub card>Privacy</Sub>
        <Group>
          <R id="accounts" />
          <R id="cookies" />
        </Group>
      </>
    ),
  };

  const subPages: Record<SubId, JSX.Element> = {
    notifications: (
      <>
        <PageTitle back={() => setSub(null)}>Choose notifications</PageTitle>
        <Group>
          {NOTIFY.map((k) => (
            <R key={k} id={k}>
              <Switch label={st[k] ? "On" : "Off"} labelPosition="after" checked={st[k]} disabled={!st.notifyWindows} onChange={(_, d) => set({ [k]: d.checked })} />
            </R>
          ))}
        </Group>
      </>
    ),
    sounds: (
      <>
        <PageTitle back={() => setSub(null)}>Choose sounds</PageTitle>
        <Group>
          {SOUND_GROUPS.map((g) => (
            <R key={g.id} id={`sound-${g.id}`}>
              {localSw(groups[g.id], (v) => (setSoundGroup(g.id, v), setGroups((old) => ({ ...old, [g.id]: v }))), !sounds)}
            </R>
          ))}
        </Group>
      </>
    ),
  };

  // Search (frame 13): every row whose title or description has the words, grouped by page; picking one jumps there.
  const q = query.trim().toLowerCase();
  // Rows the page hides right now (Custom theme colors, schedule times, the proxy login) aren't listed: the jump
  // would find nothing.
  const hidden = new Set([
    ...(custom ? [] : ["accent", "background", "contrast"]),
    ...(st.proxyMode === "custom" ? [] : ["proxyUser", "proxyPassword"]),
  ]);
  const results = q
    ? Object.entries(ROWS).filter(([id, r]) => !hidden.has(id) && `${r.title} ${r.desc ?? ""} ${r.words ?? ""}`.toLowerCase().includes(q))
    : [];
  const resultPages = [...new Set(results.map(([, r]) => r.page))];
  const searchPage = (
    <>
      <PageTitle>Results for “{query.trim()}”</PageTitle>
      {results.length === 0 && <span style={{ color: c.text2, fontSize: 13 }}>Nothing found</span>}
      {resultPages.map((p) => (
        <div key={p} style={{ display: "contents" }}>
          <Sub card>{pageLabel(p)}</Sub>
          <Group>
            {results
              .filter(([, r]) => r.page === p)
              .map(([id, r]) => (
                <Row key={id} title={r.title === "WinDM" && version ? versionTitle : r.title} desc={r.desc} onClick={() => go(id)}>
                  <Button look="icon" label={`Go to ${r.title}`} icon={<I.ChevronRight size={16} />} onClick={(e) => (e.stopPropagation(), go(id))} />
                </Row>
              ))}
          </Group>
        </div>
      ))}
    </>
  );

  const searchBox = <Field search placeholder="Search settings" aria-label="Search settings" value={query} onChange={(_, d) => setQuery(d.value)} style={{ width: "100%", marginBottom: 8, flexShrink: 0 }} />;

  return (
    <Pane
      title="Settings"
      look="settings"
      onClose={onClose}
      onBack={stepBack}
      nav={
        <>
          {!compact && searchBox}
          <SideNav label="Settings pages" bar={false} value={q ? "" : page} onSelect={(v) => (setQuery(""), openPage(v as PageId))}>
            {visiblePages.map((group, i) => (
              <div key={i} style={{ display: "contents" }}>
                {i > 0 && <SideDivider full />}
                {group.map((x) => (
                  <SideItem key={x.id} value={x.id} label={x.label} icon={x.icon} />
                ))}
              </div>
            ))}
          </SideNav>
        </>
      }
    >
      {/* Narrow window: one page too; Pane's ☰ button opens the page list (owner, FEEDBACK #107). */}
      <div ref={content} style={{ display: "contents" }}>
        {compact && searchBox}
        {q ? searchPage : sub ? subPages[sub] : pages[page]}
      </div>
    </Pane>
  );
}

// ---------------------------------------------------------------- speed box with KB/s | MB/s

type SpeedUnit = "kb" | "mb";
const unitKey = (id: string) => `windm-speed-unit-${id}`;

/** A speed limit typed in KB/s or MB/s (owner, 2026-11-28). Stored as KB/s (1 MB/s = 1024 KB/s); which unit each box
 *  shows is remembered on this PC. One box (owner's pick, design B: docs/plans/speed-unit-b-dark.png): the number with
 *  its arrows, a thin line, then the unit drop-down with ONE plain down arrow (owner, 2026-11-29: never up/down arrows).
 *  `data-speedbox` in global.css draws the light-mode field line around the whole box instead of around each part. */
function SpeedField({ id, kbps, min, onChange }: { id: string; kbps: number; min: number; onChange: (kbps: number) => void }) {
  const isMobile = useIsMobile();
  const narrow = useNarrower(640);
  const compact = isMobile || narrow;
  const [unit, setUnitState] = useState<SpeedUnit>(() => {
    try {
      return localStorage.getItem(unitKey(id)) === "mb" ? "mb" : "kb";
    } catch {
      return "kb";
    }
  });
  const setUnit = (u: SpeedUnit) => {
    setUnitState(u);
    try {
      localStorage.setItem(unitKey(id), u);
    } catch {
      /* only a convenience */
    }
  };
  const MAX = 10_000_000;
  const mb = unit === "mb";
  const shown = mb ? Math.round((kbps / 1024) * 100) / 100 : kbps;
  return (
    <span data-speedbox="" style={{ display: "inline-flex", alignItems: "center", height: compact ? 40 : 28, maxWidth: "100%", borderRadius: 8, backgroundColor: c.field, boxSizing: "border-box" }}>
      <NumberField
        style={{ width: 84, minWidth: 0, backgroundColor: "transparent" }}
        aria-label={mb ? "MB/s" : "KB/s"}
        value={shown}
        min={mb ? min / 1024 : min}
        max={mb ? MAX / 1024 : MAX}
        step={mb ? 0.1 : 1}
        precision={mb ? 2 : 0}
        onChange={(_, d) => {
          const v = d.value ?? Number(d.displayValue);
          if (!Number.isFinite(v)) return;
          onChange(Math.min(MAX, Math.max(min, Math.round(mb ? v * 1024 : v))));
        }}
      />
      <Select
        chevron="down"
        aria-label="Unit"
        className={compact ? "h-10 rounded-l-none border-l bg-transparent hover:bg-transparent dark:bg-transparent dark:hover:bg-transparent" : "h-7 rounded-l-none border-l bg-transparent hover:bg-transparent dark:bg-transparent dark:hover:bg-transparent"}
        style={{ borderLeft: `1px solid ${c.divider}`, paddingLeft: 10, paddingRight: 8, gap: 6 }}
        value={mb ? "MB/s" : "KB/s"}
        selectedOptions={[unit]}
        onOptionSelect={(_, d) => d.optionValue && setUnit(d.optionValue as SpeedUnit)}
      >
        <Option value="kb">KB/s</Option>
        <Option value="mb">MB/s</Option>
      </Select>
    </span>
  );
}
