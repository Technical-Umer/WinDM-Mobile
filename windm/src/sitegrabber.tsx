// Site grabber (v1.5, approved mockups 4 and 8–9):
// - "Grab a new page": one link field + Grab; the page's picture (click → big scrollable preview); Save as PNG / PDF /
//   HTML and Grab SVGs; filter + format chips; the file table; Save to + Download (grabber.tsx).
// - Sidebar = saved sites: one per website with how many things were saved from it. Clicking one shows everything
//   saved from it, grouped as Pages, SVGs, Images, Videos and files. Files stay in their separate folders
//   (owner: WinDM\Link Grabber, WinDM\SVG Grabber, WinDM\GIFs) and are only shown together here.
// - "SVGs": the SVG page of a grab, with Back (the grab page keeps everything).
// - GIFs & stickers at the bottom of the sidebar (gifs.tsx).
// Fluent UI React v9 components; small icons Hugeicons.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Body1, Button, Caption1, Input, makeStyles, mergeClasses, Text, tokens, Tooltip } from "@fluentui/react-components";
import { Spinner } from "./ui/Spinner";
import { api, AppState, formatBytes, SavedSite, SiteFile } from "./api";
import { GrabberPage, HandedLinks, PreviewDialog, PreviewItem, previewKind } from "./grabber";
import type { SvgGrab } from "./svggrabber";
// The SVG editor (with SVGO, the biggest library) loads only when it's opened (phase 8: smaller start).
const Editor = lazy(() => import("./svggrabber").then((m) => ({ default: m.Editor })));
const SvgGrabberPage = lazy(() => import("./svggrabber").then((m) => ({ default: m.SvgGrabberPage })));
import { GifsPage } from "./gifs";
import { NameIcon } from "./fileicon";
import { ExplorerMenu } from "./menu";
import { MenuItem } from "./ui/Menu";
import { Checkbox } from "./ui/Toggles";
import { copiedFiles } from "./clipboard";
import { I } from "./icons";
import { Chips, usePageStyles } from "./page";
import { SideGroup, SideItem, SideNav } from "./sidebar";
import { c } from "./theme";
import { Button as V2Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { Switcher } from "./ui/Switcher";
import { Grow } from "./ui/Card";
import { Dialog } from "./ui/Dialog";
import { useIsMobile } from "./responsive";

// Figma 175019-7175 (saved site); values in docs/plans/phase-6.md.
const useStyles = makeStyles({
  head: { display: "flex", gap: "16px", alignItems: "center", padding: "14px 16px 10px", flexShrink: 0, minWidth: 0 },
  headMobile: { flexDirection: "column", alignItems: "stretch", gap: "10px", padding: "10px 12px" },
  mini: { width: "176px", height: "99px", borderRadius: "8px", overflow: "hidden", backgroundColor: c.field, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", color: c.text3 },
  miniMobile: { width: "100%", maxWidth: "220px", aspectRatio: "16 / 9", height: "auto" },
  miniImg: { width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" },
  info: { flex: 1, display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 },
  siteName: { fontSize: "18px", lineHeight: "24px", fontWeight: tokens.fontWeightSemibold, color: c.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  siteLine: { fontSize: "12px", lineHeight: "16px", color: c.text3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  siteLineMobile: { whiteSpace: "normal", overflow: "visible", wordBreak: "break-word" },
  actions: { display: "flex", gap: "6px", flexWrap: "wrap", paddingTop: "6px" },
  actionsMobile: { gap: "8px" },
  bar: { display: "flex", alignItems: "center", gap: "10px", padding: "4px 16px 6px", flexShrink: 0, flexWrap: "wrap", minWidth: 0 },
  barMobile: { padding: "4px 12px 6px", gap: "8px" },
  filter: { flex: "1 1 180px", minWidth: 0, maxWidth: "100%" },
  switcherWrap: { maxWidth: "100%", minWidth: 0, overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none", "::-webkit-scrollbar": { display: "none" } },
  scroll: { flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", display: "flex", flexDirection: "column", gap: "16px", padding: "6px 16px 16px" },
  // Phones: the site header, filter bar and files scroll as one, so the bar isn't pushed off a short (landscape)
  // screen (responsive check 2026-12-10), like the grab page.
  scrollMobile: { padding: "6px 12px 16px", flex: "none", minHeight: "auto", overflowY: "visible" },
  mobileScroll: { flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", display: "flex", flexDirection: "column", overscrollBehavior: "contain" },
  together: { display: "contents" },
  group: { display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 },
  sectionHead: { display: "flex", alignItems: "center", gap: "6px" },
  sectionTitle: { fontSize: "13px", lineHeight: "18px", fontWeight: tokens.fontWeightSemibold, color: c.text },
  sectionCount: { fontSize: "12px", lineHeight: "16px", color: c.text3 },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(144px, 1fr))", gap: "10px" },
  card: {
    width: "100%",
    minWidth: 0,
    padding: 0,
    textAlign: "left",
    font: "inherit",
    color: "inherit",
    borderRadius: "8px",
    backgroundColor: c.field,
    border: "none",
    overflow: "hidden",
    cursor: "default",
    display: "flex",
    flexDirection: "column",
    ":hover": { backgroundColor: c.hover },
    ":hover .card-tick": { opacity: 1 },
    ":focus-visible": { outline: `2px solid ${tokens.colorStrokeFocus2}` },
    position: "relative",
  },
  // Picked cards look like picked table rows (white 9 %), like the GIFs page (v1.8 test #77).
  cardOn: { backgroundColor: c.selected, ":hover": { backgroundColor: c.selected } },
  tick: { position: "absolute", top: "6px", left: "6px", zIndex: 1, opacity: 0, transitionProperty: "opacity", transitionDuration: tokens.durationFaster, display: "flex", padding: "3px", borderRadius: "6px", backgroundColor: c.frost },
  tickMobile: { opacity: 1, top: "2px", left: "2px", minWidth: "40px", minHeight: "40px", alignItems: "center", justifyContent: "center", padding: 0, borderRadius: "8px" },
  tickOn: { opacity: 1 },
  pickBar: { display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", color: c.text2, flexWrap: "wrap" },
  art: { height: "96px", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", color: c.text, backgroundColor: c.field },
  artImg: { width: "100%", height: "100%", objectFit: "cover", display: "block" },
  artSvg: { maxWidth: "60%", maxHeight: "60%", objectFit: "contain", display: "block" },
  meta: { padding: "8px 10px 10px", display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 },
  metaName: { fontSize: "13px", lineHeight: "18px", color: c.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  metaInfo: { fontSize: "12px", lineHeight: "16px", color: c.text3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  none: { padding: "48px 0", textAlign: "center", color: c.text2 },
  backBar: { display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 },
  hidden: { display: "none" },
  // Edge to edge in the card: the Figma frames carry their own 16 px insets (175036-9440).
  page: { display: "flex", flexDirection: "column", flex: 1, minHeight: 0, minWidth: 0, position: "relative", margin: "-8px -12px 0" },
  pageMobile: { margin: 0 },
  subBar: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "4px 4px 8px",
    overflowX: "auto",
    overflowY: "hidden",
    flexShrink: 0,
    borderBottom: `1px solid ${c.divider}`,
    scrollbarWidth: "none",
    "::-webkit-scrollbar": { display: "none" },
  },
  subBtn: { flexShrink: 0, minHeight: "40px" },
  sheetList: { display: "flex", flexDirection: "column", gap: "6px" },
  sheetItem: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    width: "100%",
    minHeight: "44px",
    padding: "8px 12px",
    borderRadius: "8px",
    border: "none",
    backgroundColor: c.field,
    color: c.text,
    textAlign: "left",
    cursor: "pointer",
    font: "inherit",
    ":hover": { backgroundColor: c.hover },
  },
  sheetItemOn: { backgroundColor: c.selected, fontWeight: tokens.fontWeightSemibold },
  sheetItemName: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "14px" },
  sheetItemCount: { fontSize: "12px", color: c.text3, flexShrink: 0 },
});

// ------------------------------------------------------------------ sidebar

/** Sidebar (Figma 175019-6428): group "Grabber" with Grab a new page and GIFs & stickers (owner: at the top),
 * then group "Saved sites". */
export function SiteGrabberLists({ value, query, onSelect }: { value: string; query: string; onSelect: (v: string) => void }) {
  const sites = useSavedSites();
  const [gifs, setGifs] = useState(0);
  useEffect(() => {
    const load = () => api.listGifs().then((l) => setGifs(l?.length ?? 0)).catch(() => {});
    load();
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, []);
  const q = query.trim().toLowerCase();
  const shown = sites.filter((x) => !q || x.site.toLowerCase().includes(q));
  return (
    <SideNav label="Site grabber" value={value} onSelect={onSelect}>
      <SideGroup id="grabber" label="Grabber">
        <SideItem value="links" icon={<I.Add />} label="Grab a new page" />
        <SideItem value="gifs" icon={<I.Gif />} label="GIFs & stickers" count={gifs || undefined} />
      </SideGroup>
      <SideGroup id="saved-sites" label="Saved sites">
        {shown.map((x) => (
          <SideItem key={x.site} value={x.site} icon={<I.Site />} label={x.site} count={x.count || undefined} />
        ))}
        {shown.length === 0 && <Caption1 style={{ padding: "4px 10px", color: c.text3 }}>{q ? "No site matches" : "Nothing saved yet"}</Caption1>}
      </SideGroup>
    </SideNav>
  );
}

// Saved sites, shared by the sidebar and the pages; refreshed when something is saved.
let sitesCache: SavedSite[] = [];
const listeners = new Set<(s: SavedSite[]) => void>();
export function refreshSavedSites() {
  api
    .savedSites()
    .then((list) => {
      sitesCache = list;
      listeners.forEach((f) => f(list));
    })
    .catch(() => {});
}
function useSavedSites() {
  const [sites, setSites] = useState<SavedSite[]>(sitesCache);
  useEffect(() => {
    listeners.add(setSites);
    refreshSavedSites();
    const timer = setInterval(refreshSavedSites, 10_000);
    return () => {
      listeners.delete(setSites);
      clearInterval(timer);
    };
  }, []);
  return sites;
}

// ------------------------------------------------------------------ cards

type Group = "pages" | "svgs" | "images" | "files";
const IMAGE = ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico"];
const ext = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
function groupOf(f: SiteFile, site: string): Group {
  const e = ext(f.name);
  if ((e === "pdf" || e === "html" || e === "htm" || (e === "png" && f.kind === "Link Grabber")) && f.name.toLowerCase().startsWith(site.toLowerCase())) return "pages";
  if (e === "svg") return "svgs";
  if (IMAGE.includes(e)) return "images";
  return "files";
}

/** The picture of a saved file, loaded when the card scrolls into view. */
function Art({ file }: { file: SiteFile }) {
  const s = useStyles();
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const e = ext(file.name);
  // Empty files (a download that failed) get no preview, only their icon (owner, v1.8 test #76).
  const [broken, setBroken] = useState(false);
  const showable = (IMAGE.includes(e) || e === "svg") && file.size > 0 && file.size < 8 * 1024 * 1024;
  useEffect(() => {
    if (!showable || !ref.current) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((x) => x.isIntersecting)) {
        io.disconnect();
        api.readMedia(file.path).then(setSrc).catch(() => {});
      }
    });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [file.path, showable]);
  return (
    <div ref={ref} className={s.art}>
      {src && !broken ? (
        <img className={e === "svg" ? s.artSvg : s.artImg} src={src} alt="" onError={() => setBroken(true)} />
      ) : e === "pdf" ? (
        <I.Pdf size={28} />
      ) : e === "html" || e === "htm" || e === "mhtml" ? (
        <I.Html size={28} />
      ) : e === "svg" ? (
        <I.Code size={28} />
      ) : (
        <NameIcon name={file.name} category="other" size={28} />
      )}
    </div>
  );
}

/** `onPick`: Ctrl / Shift + click, or the tick in the corner, picks the card (owner, v1.9.2 #100); a plain click
 * previews. */
function Card({ art, name, info, onOpen, onPreview, onMenu, picked, onPick, isMobile }: { art: React.ReactNode; name: string; info: string; onOpen: () => void; onPreview?: () => void; onMenu?: (x: number, y: number) => void; picked?: boolean; onPick?: (e: { ctrlKey: boolean; shiftKey: boolean }) => void; isMobile?: boolean }) {
  const s = useStyles();
  return (
    <button
      type="button"
      className={mergeClasses(s.card, picked && s.cardOn)}
      style={onPreview ? { cursor: "zoom-in" } : undefined}
      onClick={(e) => (onPick && (e.ctrlKey || e.metaKey || e.shiftKey) ? onPick({ ctrlKey: true, shiftKey: e.shiftKey }) : onPreview?.())}
      onDoubleClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      onContextMenu={(e) => {
        if (!onMenu) return;
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
      title={name}
    >
      {onPick && (
        <span
          className={mergeClasses("card-tick", s.tick, isMobile && s.tickMobile, (picked || isMobile) && s.tickOn)}
          onClick={(e) => {
            e.stopPropagation();
            if (!(e.target as HTMLElement).closest("button")) onPick({ ctrlKey: true, shiftKey: false });
          }}
        >
          <Checkbox checked={!!picked} aria-label={`Pick ${name}`} onChange={() => onPick({ ctrlKey: true, shiftKey: false })} />
        </span>
      )}
      {art}
      <div className={s.meta}>
        <span className={s.metaName}>{name}</span>
        <span className={s.metaInfo}>{info}</span>
      </div>
    </button>
  );
}

// ------------------------------------------------------------------ a saved site

/** The owner's order for file types on a saved site (v1.9.2 #100); other types after these. JPEG counts as JPG. */
const TYPE_ORDER = ["svg", "png", "pdf", "html", "mp4", "jpg"];
const typeOf = (f: SiteFile) => {
  const e = ext(f.name) || "file";
  return e === "jpeg" ? "jpg" : e === "htm" ? "html" : e;
};
const typeRank = (t: string) => (TYPE_ORDER.includes(t) ? TYPE_ORDER.indexOf(t) : TYPE_ORDER.length);
const HIDDEN_FILES = "windm-hidden-site-files";
const readHidden = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN_FILES) ?? "[]");
  } catch {
    return [];
  }
};
const writeHidden = (paths: string[]) => {
  try {
    localStorage.setItem(HIDDEN_FILES, JSON.stringify(paths.slice(-5000)));
  } catch {
    /* only this session */
  }
};

function SavedSiteView({ site, query, onGrab, onSvgs, onRemoved, isMobile: propMobile, isAndroid }: { site: string; query: string; onGrab: (url: string) => void; onSvgs: (g: SvgGrab) => void; onRemoved: () => void; isMobile?: boolean; isAndroid?: boolean }) {
  const s = useStyles();
  const p = usePageStyles();
  const viewportMobile = useIsMobile();
  const isMobile = propMobile ?? viewportMobile;
  const [files, setFiles] = useState<SiteFile[] | null>(null);
  // Owner (v1.9.2 #100): pick files and take them off this list; the files stay on the PC (like "Remove from list"
  // for a site). Kept in this PC's WinDM data (localStorage).
  const [hiddenFiles, setHiddenFiles] = useState<string[]>(readHidden);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  // Owner (v1.8 test #76): a file-type filter like the grab page instead of Pages / SVGs / Images / Videos.
  const [format, setFormat] = useState("all");
  const [preview, setPreview] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ name: string; svg: string; source: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [menu, setMenu] = useState<{ file: SiteFile; x: number; y: number } | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const load = () => {
    api.siteFiles(site).then(setFiles).catch(() => setFiles([]));
  };
  useEffect(() => {
    setFiles(null);
    setPicked(new Set());
    setFormat("all");
    setPreview(null);
    setShot(null);
    load();
  }, [site]);
  const q = (text || query).trim().toLowerCase();
  // Only files that were saved (owner, v1.9.2 #100: a page's SVG grabs that were never saved don't show; saved SVGs
  // show one by one under SVG).
  const named = useMemo(() => [...(files ?? [])].filter((f) => !hiddenFiles.includes(f.path) && (!q || f.name.toLowerCase().includes(q))).sort((a, b) => b.at - a.at), [files, q, hiddenFiles]);
  // One filter per file type found, in the owner's order (SVG, PNG, PDF, HTML, MP4, JPG), then the rest by count.
  const present = useMemo(() => {
    const count = new Map<string, number>();
    for (const f of named) count.set(typeOf(f), (count.get(typeOf(f)) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => typeRank(a[0]) - typeRank(b[0]) || b[1] - a[1]);
  }, [named]);
  // "All": grouped by type in that order; a type filter: that type only. The preview steps through them in this order.
  const shown = format === "all" ? present.flatMap(([t]) => named.filter((f) => typeOf(f) === t)) : named.filter((f) => typeOf(f) === format);
  const pickFile = (f: SiteFile, e: { shiftKey: boolean }) => {
    const paths = shown.map((x) => x.path);
    const next = new Set(picked);
    if (e.shiftKey && anchor.current && paths.includes(anchor.current)) {
      const [a, b] = [paths.indexOf(anchor.current), paths.indexOf(f.path)].sort((x, y) => x - y);
      paths.slice(a, b + 1).forEach((x) => next.add(x));
    } else if (!next.delete(f.path)) next.add(f.path);
    anchor.current = f.path;
    setPicked(next);
  };
  const removePicked = () => {
    const next = [...hiddenFiles, ...picked];
    setHiddenFiles(next);
    writeHidden(next);
    setPicked(new Set());
  };
  const items: PreviewItem[] = shown.map((f) => ({ name: f.name, ext: ext(f.name), category: "other", size: f.size, path: f.path }));
  const canPreview = (i: number) => !!previewKind(items[i]) && shown[i].size > 0;
  const editSvg = (path: string, name: string) =>
    api
      .readMedia(path)
      .then((d) => setEditing({ name, svg: new TextDecoder().decode(Uint8Array.from(atob(d.split(",")[1] ?? ""), (ch) => ch.charCodeAt(0))), source: "file" }))
      .catch(() => {});
  // The site's picture: its newest saved page picture.
  const pagePng = (files ?? []).filter((f) => groupOf(f, site) === "pages" && ext(f.name) === "png").sort((a, b) => b.at - a.at)[0];
  useEffect(() => {
    if (pagePng && pagePng.size < 20 * 1024 * 1024) api.readMedia(pagePng.path).then(setShot).catch(() => {});
  }, [pagePng?.path]);
  const total = named.length;
  const newest = Math.max(0, ...(files ?? []).map((f) => f.at));
  const lastPage: string | undefined = undefined;
  const fileCard = (f: SiteFile, i: number) => (
    <Card
      key={f.path}
      isMobile={isMobile}
      picked={picked.has(f.path)}
      onPick={(e) => pickFile(f, e)}
      art={<Art file={f} />}
      name={f.name}
      info={`${(ext(f.name) || "file").toUpperCase()} · ${formatBytes(f.size)}`}
      onOpen={() => api.openPath(f.path)}
      onPreview={canPreview(i) ? () => setPreview(i) : undefined}
      onMenu={(x, y) => setMenu({ file: f, x, y })}
    />
  );
  const folderOf = async () => {
    const kind = (files ?? [])[0]?.kind ?? "Link Grabber";
    api.openFolder(await api.grabFolder(kind, site));
  };

  return (
    <>
      <div className={isMobile ? s.mobileScroll : s.together}>
      <div className={mergeClasses(s.head, isMobile && s.headMobile)}>
        <div className={mergeClasses(s.mini, isMobile && s.miniMobile)}>{shot ? <img className={s.miniImg} src={shot} alt="" /> : <I.Site size={28} />}</div>
        <div className={s.info}>
          <span className={s.siteName}>{site}</span>
          <span className={mergeClasses(s.siteLine, isMobile && s.siteLineMobile)}>
            {files === null ? "Loading…" : `${total} ${total === 1 ? "thing" : "things"} saved${newest ? ` · last saved ${new Date(newest).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })}` : ""}`}
          </span>
          <div className={mergeClasses(s.actions, isMobile && s.actionsMobile)}>
            <V2Button look="primary" icon={<I.Globe size={14} />} onClick={() => onGrab(lastPage ?? `https://${site}/`)}>
              Grab again
            </V2Button>
            <V2Button icon={<I.Folder size={14} />} onClick={folderOf}>
              Open folder
            </V2Button>
            <V2Button
              icon={<I.Delete size={14} />}
              onClick={() =>
                api.hideSite(site).then(() => {
                  refreshSavedSites();
                  onRemoved();
                })
              }
            >
              Remove from list
            </V2Button>
          </div>
        </div>
      </div>
      <div className={mergeClasses(s.bar, isMobile && s.barMobile)}>
        <Field className={s.filter} contentBefore={<I.Filter size={14} />} value={text} placeholder="Filter by name" aria-label="Filter by name" onChange={(_, d) => setText(d.value)} />
        <div className={s.switcherWrap}>
          <Switcher label="Formats" value={format} onChange={setFormat} items={[{ value: "all", label: `All (${named.length})` }, ...present.map(([e, n]) => ({ value: e, label: `${e.toUpperCase()} (${n})` }))]} />
        </div>
        <Grow />
        {picked.size > 0 ? (
          <span className={s.pickBar}>
            {picked.size} picked
            <V2Button icon={<I.Delete size={14} />} onClick={removePicked}>
              Remove from list
            </V2Button>
            <V2Button look="subtle" onClick={() => setPicked(new Set())}>
              Select none
            </V2Button>
          </span>
        ) : (
          shown.length > 0 && (
            <V2Button look="subtle" onClick={() => setPicked(new Set(shown.map((f) => f.path)))}>
              Select all
            </V2Button>
          )
        )}
        <V2Button look="icon" label="Refresh" icon={<I.Refresh size={16} />} onClick={load} />
      </div>
      <div className={mergeClasses(s.scroll, isMobile && s.scrollMobile)}>
        {files === null ? (
          <Spinner size="small" />
        ) : total === 0 ? (
          <div className={s.none}>Nothing saved from this site.</div>
        ) : (
          <>
            {(format === "all" ? present.map(([t]) => t) : [format]).map((t) => {
              const group = shown.filter((f) => typeOf(f) === t);
              if (!group.length) return null;
              return (
                <section key={t} className={s.group} aria-label={t.toUpperCase()}>
                  {format === "all" && (
                    <div className={s.sectionHead}>
                      <span className={s.sectionTitle}>{t.toUpperCase()}</span>
                      <span className={s.sectionCount}>{group.length}</span>
                    </div>
                  )}
                  <div className={s.grid}>{group.map((f) => fileCard(f, shown.indexOf(f)))}</div>
                </section>
              );
            })}
            {shown.length === 0 && <div className={s.none}>Nothing matches the filter.</div>}
          </>
        )}
      </div>
      </div>
      {preview !== null && items[preview] && (
        <PreviewDialog
          items={items}
          index={preview}
          setIndex={setPreview}
          actions={(item) => (
            <>
              {item.ext === "svg" && (
                <Button icon={<I.Paint />} onClick={() => { if (item.path) editSvg(item.path, item.name); setPreview(null); }}>
                  Edit SVG
                </Button>
              )}
              <Button icon={<I.Folder />} onClick={() => item.path && api.openFolder(item.path)}>
                Show in folder
              </Button>
              <Button appearance="primary" icon={<I.Open />} onClick={() => item.path && api.openPath(item.path)}>
                Open
              </Button>
            </>
          )}
          onClose={() => setPreview(null)}
        />
      )}
      {editing && (
        <Suspense fallback={null}>
          <Editor item={editing} site={site} isMobile={isMobile} onClose={() => setEditing(null)} onSaved={(msg) => setSaved(msg)} />
        </Suspense>
      )}
      {saved && (
        <Caption1 style={{ position: "absolute", bottom: 12, left: 16, color: c.text2 }} onClick={() => setSaved(null)}>
          {saved}
        </Caption1>
      )}
      {menu && (
        <ExplorerMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <MenuItem icon={<I.Open />} secondaryContent="Enter" onClick={() => { api.openPath(menu.file.path); setMenu(null); }}>
            Open
          </MenuItem>
          <MenuItem icon={<I.Folder />} onClick={() => { api.openFolder(menu.file.path); setMenu(null); }}>
            Show in folder
          </MenuItem>
          {isAndroid ? (
            // Android: no file clipboard; the system share sheet sends the file to another app instead.
            <MenuItem icon={<I.Copy />} onClick={() => { api.shareFiles([menu.file.path]).catch(() => {}); setMenu(null); }}>
              Share
            </MenuItem>
          ) : (
            <MenuItem icon={<I.Copy />} onClick={() => { api.copyFiles([menu.file.path]).then(() => copiedFiles(1)).catch(() => {}); setMenu(null); }}>
              Copy
            </MenuItem>
          )}
        </ExplorerMenu>
      )}
    </>
  );
}

// ------------------------------------------------------------------ the section

export function SiteGrabber({
  view,
  titleSlot,
  state,
  handed,
  svgGrab,
  onStarted,
  query,
  auto,
  onOpenSite,
  onSvgs,
  onBack,
  onClearSvgs,
  onCover,
}: {
  /** The page link field, folded into an icon in a narrow window, is open and covers the title bar (#105). */
  onCover?: (on: boolean) => void;
  view: string;
  /** Where the page link field goes (the title bar); null while another view is shown. */
  titleSlot: HTMLElement | null;
  state: AppState;
  handed: HandedLinks | null;
  auto?: { url: string; nonce: number } | null;
  svgGrab: SvgGrab | null;
  onStarted: (id: string) => void;
  query: string;
  onOpenSite: (site: string) => void;
  onSvgs: (grab: SvgGrab) => void;
  onBack: () => void;
  /** SVGs page "Clear": drop this SVG grab (Figma 175036-9904). */
  onClearSvgs: () => void;
}) {
  const s = useStyles();
  const p = usePageStyles();
  const isMobile = useIsMobile(state.platform);
  const sites = useSavedSites();
  const [sitesOpen, setSitesOpen] = useState(false);
  const [grabAgain, setGrabAgain] = useState<{ url: string; nonce: number } | null>(null);
  const isSavedSiteView = view !== "links" && view !== "svgs" && view !== "gifs";
  // The grab page stays mounted while the SVG page or a saved site is open, so Back finds everything as it was.
  const grabPage = (
    <div className={mergeClasses(s.page, isMobile && s.pageMobile, view !== "links" && s.hidden)}>
      <GrabberPage titleSlot={view === "links" ? titleSlot : null} state={state} handed={handed} auto={grabAgain && (!auto || grabAgain.nonce > auto.nonce) ? grabAgain : auto} onStarted={onStarted} onSvgs={onSvgs} onSaved={refreshSavedSites} onCover={onCover} />
    </div>
  );
  let other: React.ReactNode = null;
  if (view === "svgs")
    other = (
      <div className={mergeClasses(s.page, isMobile && s.pageMobile)}>
        <Suspense fallback={null}>
          <SvgGrabberPage grab={svgGrab} titleSlot={titleSlot} isMobile={isMobile} isAndroid={state.platform === "android"} onBack={onBack} onClear={onClearSvgs} />
        </Suspense>
      </div>
    );
  else if (view === "gifs")
    other = (
      <div className={mergeClasses(s.page, isMobile && s.pageMobile)}>
        <GifsPage tasks={state.tasks} downloadDir={state.settings.downloadDir} isMobile={isMobile} />
      </div>
    );
  else if (view !== "links")
    other = (
      <div className={mergeClasses(s.page, isMobile && s.pageMobile)}>
        <SavedSiteView
          isAndroid={state.platform === "android"}
          site={view}
          query={query}
          isMobile={isMobile}
          onGrab={(url) => {
            setGrabAgain({ url, nonce: Date.now() });
            onOpenSite("links");
          }}
          onSvgs={onSvgs}
          onRemoved={() => onOpenSite("links")}
        />
      </div>
    );
  return (
    <>
      {isMobile && (
        <div className={s.subBar} role="navigation" aria-label="Site grabber views">
          <V2Button className={s.subBtn} look={view === "links" ? "primary" : "secondary"} icon={<I.Globe size={14} />} onClick={() => onOpenSite("links")}>
            Grab page
          </V2Button>
          <V2Button className={s.subBtn} look={view === "svgs" ? "primary" : "secondary"} icon={<I.Code size={14} />} onClick={() => onOpenSite("svgs")}>
            SVGs
          </V2Button>
          {/* GIFs & stickers come from the browser add-on's Save button: there's no add-on on Android. */}
          {state.platform !== "android" && (
            <V2Button className={s.subBtn} look={view === "gifs" ? "primary" : "secondary"} icon={<I.Gif size={14} />} onClick={() => onOpenSite("gifs")}>
              GIFs
            </V2Button>
          )}
          <V2Button className={s.subBtn} look={isSavedSiteView ? "primary" : "secondary"} icon={<I.Site size={14} />} onClick={() => setSitesOpen(true)}>
            Saved sites ({sites.length})
          </V2Button>
        </div>
      )}
      {grabPage}
      {other}
      {isMobile && (
        <Dialog open={sitesOpen} onClose={() => setSitesOpen(false)} title="Saved sites" width={420}>
          {sites.length === 0 ? (
            <Caption1 style={{ color: c.text3, padding: "12px 0" }}>Nothing saved yet.</Caption1>
          ) : (
            <div className={s.sheetList}>
              {sites.map((x) => (
                <button
                  key={x.site}
                  type="button"
                  className={mergeClasses(s.sheetItem, view === x.site && s.sheetItemOn)}
                  onClick={() => {
                    onOpenSite(x.site);
                    setSitesOpen(false);
                  }}
                >
                  <I.Site size={16} />
                  <span className={s.sheetItemName}>{x.site}</span>
                  <span className={s.sheetItemCount}>{x.count}</span>
                </button>
              ))}
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
