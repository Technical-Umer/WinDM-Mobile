// Torrents page (v2, phase 5; Figma "WinDM v2.2 – Torrents (dark, approved UI)" 175016-5261): the same card as the
// Downloader — toolbar, ui/Table, information panel (torrentpanel.tsx) — plus the Add torrent dialog and the
// right-click menu. The magnet / .torrent link field sits in the title bar (App.tsx). Values: docs/plans/phase-5.md.
import { useLiveTask, useLiveTasks } from "./taskstore";
import { openOrSay } from "./opener";
import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from "react";
import { makeStyles, mergeClasses, tokens } from "@fluentui/react-components";
import { Spinner } from "./ui/Spinner";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { writeText } from "./clipboard";
import { api, AppState, formatBytes, Task, timeLeft, TorrentInfo, windmPath } from "./api";
import { ExplorerMenu } from "./menu";
import { MenuDivider, MenuGroupHeader, MenuItem } from "./ui/Menu";
import { ColumnsButton, ColumnsContextMenu, useHiddenColumns } from "./columns";
import { pickFolder, RemoveDialog } from "./pages";
import { ProgressCell } from "./home";
import { I } from "./icons";
import { SelectionPanel } from "./selection";
import { Highlight, useReveal } from "./search";
import { Button } from "./ui/Button";
import { CardToolbar, Grow, ToolbarSep, useMobile } from "./ui/Card";
import { Dialog, DialogRow } from "./ui/Dialog";
import { Field, linkFieldProps } from "./ui/Field";
import { Column, StatusLabel, Table, usePageKeys } from "./ui/Table";
import { Checkbox } from "./ui/Toggles";
import { pressed } from "./shortcuts";
import { FileList, TorrentPanel, torrentStatus } from "./torrentpanel";
import type { Prefill } from "./App";
import { c } from "./theme";

export type { SpeedSample } from "./speedgraph";

const useStyles = makeStyles({
  // Pulled out to the page edges like the cards: the toolbar's own maxWidth: 100% stopped it 24 px short on the right,
  // and the type switcher with it (device test 2026-12-11).
  toolbar: { margin: "-8px -12px 0", maxWidth: "none" },
  tableArea: { display: "flex", flexDirection: "column", flex: 1, minHeight: 0, margin: "0 -4px" },
  name: { display: "flex", alignItems: "center", gap: "6px", minWidth: 0 },
  ell: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  sort: { display: "inline-flex", alignItems: "center", gap: "4px" },
  row: { display: "flex", gap: "8px", alignItems: "center", minWidth: 0, flexWrap: "wrap" },
  note: { color: c.text3, fontSize: "12px" },
  error: { color: c.critical, fontSize: "12px" },
  empty: { padding: "48px 0", textAlign: "center", color: c.text2 },
  filterStrip: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    overflowX: "auto",
    overflowY: "hidden",
    scrollbarWidth: "none",
    "::-webkit-scrollbar": { display: "none" },
    flexShrink: 0,
    maxWidth: "100%",
    padding: "2px 0",
  },
  filterChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    minHeight: "40px",
    padding: "0 12px",
    borderRadius: "9999px",
    border: `1px solid ${c.divider}`,
    backgroundColor: c.field,
    color: c.text2,
    fontSize: "13px",
    lineHeight: "18px",
    whiteSpace: "nowrap",
    flexShrink: 0,
    cursor: "pointer",
  },
  filterChipOn: {
    backgroundColor: c.selected,
    color: c.text,
    borderTopColor: c.text3,
    borderRightColor: c.text3,
    borderBottomColor: c.text3,
    borderLeftColor: c.text3,
    fontWeight: tokens.fontWeightSemibold,
  },
  filterCount: { fontSize: "12px", color: c.text3 },
  cardList: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    overflowX: "hidden",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "2px 0 12px",
    // A short page: the whole page scrolls, not only the list (App's mainMobile).
    "@media (max-height: 640px)": { flex: "0 0 auto", overflowY: "visible", overflowX: "visible" },
  },
  mCard: {
    display: "flex",
    alignItems: "flex-start",
    gap: "6px",
    padding: "10px 8px 10px 4px",
    borderRadius: "12px",
    backgroundColor: c.card,
    border: `1px solid ${c.strokeCard}`,
    minWidth: 0,
    flexShrink: 0,
    cursor: "pointer",
  },
  mCardOn: { backgroundColor: c.selected },
  mCheckWrap: {
    minWidth: "40px",
    minHeight: "40px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  mBody: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "8px", paddingTop: "2px" },
  mHead: { display: "flex", alignItems: "flex-start", gap: "8px", minWidth: 0 },
  mIcon: { display: "flex", flexShrink: 0, paddingTop: "2px" },
  mTitleWrap: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" },
  mTitle: {
    fontSize: "14px",
    lineHeight: "19px",
    fontWeight: tokens.fontWeightSemibold,
    color: c.text,
    overflowWrap: "anywhere",
    wordBreak: "break-word",
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
  },
  mMeta: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px", fontSize: "12px", lineHeight: "16px", color: c.text2 },
  mActions: { display: "flex", flexDirection: "column", gap: "4px", flexShrink: 0 },
});

const MOBILE_FILTER_IDS = new Set(["all", "downloading", "seeding", "completed", "stopped", "active", "errored"]);

export const torrentFilters: { id: string; label: string; test: (t: Task) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "downloading", label: "Downloading", test: (t) => t.status === "downloading" || t.status === "queued" },
  { id: "seeding", label: "Seeding", test: (t) => t.status === "seeding" },
  { id: "completed", label: "Completed", test: (t) => t.status === "completed" || t.status === "seeding" },
  { id: "running", label: "Running", test: (t) => t.status === "downloading" || t.status === "seeding" },
  { id: "stopped", label: "Stopped", test: (t) => t.status === "paused" || t.status === "completed" },
  { id: "active", label: "Active", test: (t) => t.speed > 0 || t.upSpeed > 0 },
  { id: "inactive", label: "Inactive", test: (t) => !(t.speed > 0 || t.upSpeed > 0) },
  { id: "checking", label: "Checking", test: (t) => t.stage === "Checking files" },
  { id: "errored", label: "Errored", test: (t) => t.status === "failed" },
];

// Figma status words: Downloading, Seeding, Completed, Stopped, Getting file list, Errored.
const statusText = (t: Task) =>
  t.status === "failed"
    ? "Errored"
    : t.stage === "Checking files"
      ? "Checking"
      : t.stage === "Finding peers" && t.status === "downloading"
        ? "Finding peers"
      : t.status === "paused"
        ? "Stopped"
        : t.status === "downloading" && !t.total
          ? "Getting file list"
          : t.status[0].toUpperCase() + t.status.slice(1);
const pct = (t: Task) => (t.status === "completed" || t.status === "seeding" ? 1 : t.total ? t.downloaded / t.total : 0);
const ratio = (t: Task) => (t.total ? t.uploaded / t.total : 0);

type SortKey = "name" | "size" | "progress" | "down" | "status" | "seeds" | "peers" | "up" | "ratio";
const sorters: Record<SortKey, (a: Task, b: Task) => number> = {
  name: (a, b) => a.fileName.localeCompare(b.fileName),
  size: (a, b) => (a.total ?? 0) - (b.total ?? 0),
  progress: (a, b) => pct(a) - pct(b),
  down: (a, b) => a.speed - b.speed,
  status: (a, b) => statusText(a).localeCompare(statusText(b)),
  seeds: (a, b) => (a.seeds ?? 0) - (b.seeds ?? 0),
  peers: (a, b) => (a.peers ?? 0) - (b.peers ?? 0),
  up: (a, b) => a.upSpeed - b.upSpeed,
  ratio: (a, b) => ratio(a) - ratio(b),
};

/** A .torrent file picked on Android shows as its name, not its `content://…` address (adb test 2026-12-11); the
 *  address stays the source. Links and magnets show as they are. */
function fileShown(src: string): string {
  if (!/^content:\/\//i.test(src)) return src;
  let last = src.split("/").pop() ?? src;
  try {
    last = decodeURIComponent(last);
  } catch {
    /* keep it as it is */
  }
  const name = last.split(/[/:]/).pop() ?? "";
  // Some providers give only a number (Downloads: "msf:1000123").
  return /\.torrent$/i.test(name) ? name : "Picked .torrent file";
}

export function TorrentsPage({
  state,
  prefill,
  onPrefillUsed,
  filter,
  query,
  showPanel,
  onCount,
  onFilter,
  openWindow: openWindowProp,
}: {
  /** How many rows show (the count in the search box). */
  onCount?: (n: number) => void;
  onFilter?: (filter: string) => void;
  openWindow?: (id: string) => void;
  state: AppState;
  prefill: Prefill | null;
  onPrefillUsed: () => void;
  filter: string;
  query: string;
  showPanel: boolean;
  openSettings: () => void;
}) {
  const s = useStyles();
  const isMobile = useMobile(state.platform);
  const openWindow = openWindowProp ?? (() => {});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Task[] | null>(null);
  const [menu, setMenu] = useState<{ task: Task; x: number; y: number } | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean } | null>(null);
  const [hidden, setHidden] = useHiddenColumns("torrents");

  // A link from the title bar or the copied-link offer opens the Add dialog once, then is used up.
  useEffect(() => {
    if (prefill?.url !== undefined) {
      setAdding(prefill.url);
      onPrefillUsed();
    }
  }, [prefill?.nonce]);

  // Sorted by a live value (progress, speeds, peers, ratio): follow the task store so the order keeps up (M6 part 2).
  const liveSort = !!sort && !["name", "size", "status"].includes(sort.key);
  const live = useLiveTasks(state.tasks, liveSort);
  const torrents = live.filter((t) => t.kind === "torrent");
  const shown = useMemo(() => {
    const f = torrentFilters.find((x) => x.id === filter) ?? torrentFilters[0];
    const q = query.trim().toLowerCase();
    const list = torrents.filter((t) => f.test(t) && (!q || t.fileName.toLowerCase().includes(q)));
    if (!sort) return list.sort((a, b) => b.addedAt - a.addedAt);
    return list.sort((a, b) => (sort.desc ? -1 : 1) * sorters[sort.key](a, b));
  }, [live, filter, query, sort]);
  const picked = shown.filter((t) => selected.has(t.id));
  useEffect(() => onCount?.(shown.length), [shown.length]);
  useReveal((id) => {
    setSelected(new Set([id]));
    setActive(id);
  });
  const current = shown.find((t) => t.id === active) ?? (picked.length === 1 ? picked[0] : undefined);
  useEffect(() => {
    if (!isMobile || (!current && picked.length <= 1)) setDetailOpen(false);
  }, [isMobile, current, picked.length]);
  const startable = picked.filter((t) => t.status === "paused" || t.status === "failed" || t.status === "completed");
  const stoppable = picked.filter((t) => t.status === "downloading" || t.status === "seeding" || t.status === "queued");
  const allStarted = startable.length > 0 && startable.every((t) => t.status === "completed");
  const allSeeding = stoppable.length > 0 && stoppable.every((t) => t.status === "seeding");

  const openFile = async () => {
    try {
      const f = await openDialog({ multiple: false, filters: [{ name: "Torrent files", extensions: ["torrent"] }] });
      if (typeof f === "string") setAdding(f);
    } catch {
      /* picker unavailable */
    }
  };

  const head = (key: SortKey, title: string) => (
    <span className={s.sort}>
      {title}
      {sort?.key === key && (sort.desc ? <I.ChevronDown size={10} /> : <span style={{ display: "flex", transform: "rotate(180deg)" }}><I.ChevronDown size={10} /></span>)}
    </span>
  );
  const sortBy = (key: SortKey) => () => setSort((o) => (o?.key === key ? (o.desc ? { key, desc: false } : null) : { key, desc: true }));
  const col = (id: SortKey, label: string, width: number, cell: (t: Task) => React.ReactNode, dim = false): Column<Task> & { label: string } => ({
    id,
    label,
    title: head(id, label),
    width,
    dim,
    onHeaderClick: sortBy(id),
    cell,
  });
  // Figma widths: Name free · Size 70 · Progress 118 · Down 76 · ETA 88 (owner: wider, FEEDBACK #37) · Status 112 · Seeds 50 · Peers 66 · Up 76 · Ratio 48.
  const allColumns: (Column<Task> & { label: string })[] = [
    {
      id: "name",
      label: "Name",
      title: head("name", "Name"),
      onHeaderClick: sortBy("name"),
      cell: (t) => (
        <span className={s.name}>
          <I.Magnet size={16} />
          <span className={s.ell}><Highlight text={t.fileName} q={query} /></span>
        </span>
      ),
    },
    col("size", "Size", 70, (t) => (t.total ? formatBytes(t.total) : ""), true),
    col("progress", "Progress", 118, (t) => <ProgressCell task={t} width="fill" />),
    col("down", "Down", 76, (t) => `${formatBytes(t.status === "downloading" ? t.speed : 0)}/s`),
    { id: "eta", label: "ETA", title: "ETA", width: 88, dim: true, cell: (t) => timeLeft(t).replace(" left", "") || "∞" },
    col("status", "Status", 112, statusText),
    col("seeds", "Seeds", 50, (t) => String(t.seeds ?? 0), true),
    col("peers", "Peers", 66, (t) => `${t.peers ?? 0} (${t.peersSeen ?? 0})`, true),
    col("up", "Up", 76, (t) => `${formatBytes(t.upSpeed)}/s`),
    col("ratio", "Ratio", 48, (t) => ratio(t).toFixed(2), true),
  ];
  const columnChoices = allColumns.filter((x) => x.id !== "name").map((x) => ({ id: x.id, label: x.label }));
  // Narrow window: every column stays; the table scrolls sideways (owner, FEEDBACK #105).
  const columns = allColumns.filter((x) => x.id === "name" || !hidden.includes(x.id));

  // Explorer-style shortcuts on the selected rows (shown in the right-click menu).
  const onKeys = (e: Parameters<Parameters<typeof usePageKeys>[0]>[0]) => {
    if ((e.target as HTMLElement).closest("input, textarea")) return;
    const list = picked.length ? picked : current ? [current] : [];
    if (!list.length) return;
    // Keys from Settings › Keyboard shortcuts (shortcuts.ts).
    if (pressed("delete", e)) setRemoving(list);
    else if (pressed("copyLink", e) && !window.getSelection()?.toString()) writeText(list.map((t) => t.url).join("\n"));
    else return;
    e.preventDefault();
  };
  usePageKeys(onKeys);

  return (
    <>
      <CardToolbar
        className={s.toolbar}
        role="toolbar"
        aria-label="Torrent actions"
        // Empty space in the command bar / chip row clears the selection too (owner, v1.8 test #58).
        onMouseDown={(e) => {
          if (e.button === 0 && !(e.target as HTMLElement).closest("button, input, [role=radio], [role=tab], [role=menu]")) {
            setSelected(new Set());
            setActive(null);
          }
        }}
      >
        <Button look="icon" label="Open .torrent file" icon={<I.TorrentFile />} onClick={openFile} />
        <ToolbarSep />
        <Button look="icon" label={allStarted ? "Start seeding" : "Start"} icon={<I.Play />} onClick={() => startable.forEach((t) => api.resume(t.id))} disabled={!startable.length} />
        <Button look="icon" label={allSeeding ? "Stop seeding" : "Stop"} icon={<I.Pause />} onClick={() => stoppable.forEach((t) => api.pause(t.id))} disabled={!stoppable.length} />
        <ToolbarSep />
        <Button look="icon" label="Delete" icon={<I.Delete />} onClick={() => setRemoving(picked)} disabled={!picked.length} />
        {!isMobile && (
          <>
            <Grow />
            <ColumnsButton columns={columnChoices} hidden={hidden} setHidden={setHidden} table="Torrents" />
          </>
        )}
      </CardToolbar>

      {isMobile && (
        <div className={s.filterStrip} role="tablist" data-chips="" aria-label="Torrent filters">
          {torrentFilters
            .filter((f) => MOBILE_FILTER_IDS.has(f.id))
            .map((f) => {
              const on = filter === f.id;
              const cnt = torrents.filter(f.test).length;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  className={mergeClasses(s.filterChip, on && s.filterChipOn)}
                  onClick={() => onFilter?.(f.id)}
                >
                  <span>{f.label}</span>
                  <span className={s.filterCount}>{cnt}</span>
                </button>
              );
            })}
        </div>
      )}

      {isMobile ? (
        <div className={s.cardList} role="list" aria-label="Torrents">
          {shown.length === 0 ? (
            <div className={s.empty}>{torrents.length ? "No torrents here" : "Add a magnet link or a .torrent file to start"}</div>
          ) : (
            shown.map((t) => (
              <MobileTorrentCard
                key={t.id}
                task={t}
                query={query}
                isSelected={selected.has(t.id)}
                onToggleSelect={() => {
                  const next = new Set(selected);
                  if (next.has(t.id)) next.delete(t.id);
                  else next.add(t.id);
                  setSelected(next);
                  setActive(next.size ? t.id : null);
                }}
                onOpenDetails={() => {
                  setSelected(new Set([t.id]));
                  setActive(t.id);
                  setDetailOpen(true);
                }}
                onMore={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setActive(t.id);
                  setMenu({ task: t, x: Math.max(8, Math.min(r.left, window.innerWidth - 248)), y: r.bottom });
                }}
              />
            ))
          )}
        </div>
      ) : (
        <div className={s.tableArea}>
          <Table
            label="Torrents"
            animateKey={query.trim().toLowerCase()}
            memoKey={query}
            live={useLiveTask}
            activeId={picked.length > 1 ? null : (current?.id ?? null)}
            columns={columns}
            rows={shown}
            rowId={(t) => t.id}
            wrapHeader={(h) => (
              <ColumnsContextMenu columns={columnChoices} hidden={hidden} setHidden={setHidden} table="Torrents">
                {h}
              </ColumnsContextMenu>
            )}
            selected={selected}
            onSelect={(sel, id) => {
              setSelected(sel);
              // Nothing selected any more: the info panel and the row's icons go too (owner, v1.8 test #58).
              if (id) setActive(id);
              else if (!sel.size) setActive(null);
            }}
            // Double-click: open a finished torrent, or the download window of one that isn't (owner, v1.9.2 #89).
            onOpen={(t) => (t.status === "completed" || t.status === "seeding" ? openOrSay(t.id, false).catch(() => {}) : openWindow(t.id))}
            onMenu={(t, e) => {
              setActive(t.id);
              setMenu({ task: t, x: e.clientX, y: e.clientY });
            }}
            empty={torrents.length ? "No torrents here" : "Add a magnet link or a .torrent file to start"}
          />
        </div>
      )}

      {!isMobile && showPanel && (picked.length > 1 ? <SelectionPanel tasks={picked} /> : <TorrentPanel task={current} />)}
      {isMobile && detailOpen && (picked.length > 1 || current) && (
        <Dialog open onClose={() => setDetailOpen(false)} title={picked.length > 1 ? `${picked.length} torrents selected` : "Torrent details"} width={580}>
          {picked.length > 1 ? <SelectionPanel tasks={picked} sheet /> : <TorrentPanel task={current} sheet />}
        </Dialog>
      )}
      {adding !== null && <AddTorrentDialog state={state} initial={adding} openWindow={openWindow} onClose={() => setAdding(null)} />}
      <RemoveDialog tasks={removing} onClose={() => setRemoving(null)} />
      {menu && (
        <TorrentMenu
          {...menu}
          tasks={selected.has(menu.task.id) && picked.length > 1 ? picked : [menu.task]}
          openWindow={openWindow}
          onDetails={
            isMobile
              ? () => {
                  setActive(menu.task.id);
                  setDetailOpen(true);
                }
              : undefined
          }
          onDelete={setRemoving}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}

/** The name a magnet link gives itself (`dn=`), if any. */
function magnetName(link: string): string | null {
  const q = link.trim().replace(/^magnet:\?/i, "");
  for (const part of q.split("&")) {
    const [k, v] = part.split("=");
    if (k === "dn" && v) {
      try {
        return decodeURIComponent(v.replace(/\+/g, " "));
      } catch {
        return v;
      }
    }
  }
  return null;
}

/** Add torrent (Figma 175016-8545): link + Next, the file list, Save to; Cancel · Add stopped · Download. */
function AddTorrentDialog({ state, initial, openWindow, onClose }: { state: AppState; initial: string; openWindow: (id: string) => void; onClose: () => void }) {
  const s = useStyles();
  const [src, setSrc] = useState(initial);
  const [info, setInfo] = useState<TorrentInfo | null>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [dir, setDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inspect = async (from = src) => {
    if (!from.trim()) return;
    setBusy(true);
    setError("");
    setInfo(null);
    try {
      const i = await api.torrentInspect(from.trim());
      setInfo(i);
      setSel(new Set(i.files.map((f) => f.index)));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (initial) inspect(initial);
  }, []);
  const add = async (start: boolean) => {
    if (!info && !bare) return;
    try {
      const t = info
        ? await api.addTorrent({ src: src.trim(), name: info.name, onlyFiles: sel.size === info.files.length ? undefined : [...sel], directory: dir || undefined, start })
        : // No file list (no peer answered in time): add the magnet as it is; it gets its files once peers are found.
          await api.addTorrent({ src: src.trim(), name: magnetName(src) ?? undefined, directory: dir || undefined, start });
      // Like files: its download window opens when "Show the download window" is on (owner, v1.9.2 #89).
      if (start && state.settings.showDownloadWindow) openWindow(t.id);
      onClose();
    } catch (e) {
      setError(String(e));
    }
  };
  const isMagnet = src.trim().toLowerCase().startsWith("magnet:");
  // A magnet whose file list didn't come: it can still be added without choosing files.
  const bare = isMagnet && !info && !busy && error.startsWith("Couldn't get the file list.");
  const ready = (!!info && sel.size > 0) || bare;
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add torrent"
      width={620}
      footer={
        <>
          {/* Cancel on the left, Download on the right, like the other download windows (owner, 2026-12-11). */}
          <Button look="subtle" style={{ color: c.text2, marginRight: "auto" }} onClick={onClose}>
            Cancel
          </Button>
          <Button look="primary" icon={<I.Download size={14} />} disabled={!ready} onClick={() => add(true)}>
            Download
          </Button>
        </>
      }
    >
      <div className={s.row}>
        <Field
          style={{ flex: "1 1 180px", minWidth: 0 }}
          value={fileShown(src)}
          placeholder="magnet:?xt=urn:btih:…"
          {...linkFieldProps}
          contentBefore={<I.Magnet size={14} />}
          onChange={(_, d) => setSrc(d.value === fileShown(src) ? src : d.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              inspect();
            }
          }}
          autoFocus
        />
        <Button disabled={!src.trim() || busy} icon={busy ? <Spinner size="extra-tiny" /> : undefined} onClick={() => inspect()}>
          {busy ? "Reading…" : "Next"}
        </Button>
      </div>
      {error && <span className={s.error}>{error}</span>}
      {busy && isMagnet && <span className={s.note}>Getting the file list from other peers. This can take a minute.</span>}
      {info && <FileList files={info.files} selected={sel} setSelected={setSel} />}
      <DialogRow label="Save to">
        <div className={s.row}>
          <Field style={{ flex: "1 1 160px", minWidth: 0 }} value={dir} placeholder={windmPath(state.settings.downloadDir, "Torrents", "<torrent name>")} contentBefore={<I.Folder size={14} />} onChange={(_, d) => setDir(d.value)} />
          <Button
            onClick={async () => {
              const d = await pickFolder(dir || state.settings.downloadDir);
              if (d) setDir(d);
            }}
          >
            Browse
          </Button>
        </div>
      </DialogRow>
    </Dialog>
  );
}

function MobileTorrentCard({
  task: given,
  query,
  isSelected,
  onToggleSelect,
  onOpenDetails,
  onMore,
}: {
  task: Task;
  query: string;
  isSelected: boolean;
  onToggleSelect: () => void;
  onOpenDetails: () => void;
  onMore: (e: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  const s = useStyles();
  const t = useLiveTask(given);
  const [tone, label] = torrentStatus(t);
  const startable = t.status === "paused" || t.status === "failed" || t.status === "completed";
  const stoppable = t.status === "downloading" || t.status === "seeding" || t.status === "queued";
  const eta = timeLeft(t).replace(" left", "") || "∞";

  return (
    <div
      role="listitem"
      data-testid="mobile-torrent-card"
      data-selected={isSelected || undefined}
      className={mergeClasses(s.mCard, isSelected && s.mCardOn)}
      onClick={onOpenDetails}
    >
      <div
        className={s.mCheckWrap}
        data-mobile-touch=""
        onClick={(e) => {
          e.stopPropagation();
          if (!(e.target as HTMLElement).closest('button, [role="checkbox"]')) onToggleSelect();
        }}
      >
        <Checkbox checked={isSelected} onChange={() => onToggleSelect()} aria-label={`Select ${t.fileName}`} />
      </div>
      <div className={s.mBody}>
        <div className={s.mHead}>
          <span className={s.mIcon}>
            <I.Magnet size={18} />
          </span>
          <div className={s.mTitleWrap}>
            <span className={s.mTitle}>
              <Highlight text={t.fileName} q={query} />
            </span>
            <div>
              <StatusLabel tone={tone}>{label}</StatusLabel>
            </div>
          </div>
        </div>
        <ProgressCell task={t} width="fill" />
        <div className={s.mMeta}>
          {t.total ? <span>{formatBytes(t.total)}</span> : null}
          <span>{`↓ ${formatBytes(t.status === "downloading" ? t.speed : 0)}/s`}</span>
          <span>{`↑ ${formatBytes(t.upSpeed)}/s`}</span>
          <span>{`${t.peers ?? 0} (${t.peersSeen ?? 0}) peers`}</span>
          <span>{`Ratio ${ratio(t).toFixed(2)}`}</span>
          <span>{`ETA ${eta}`}</span>
        </div>
      </div>
      <div className={s.mActions} onClick={(e) => e.stopPropagation()}>
        {startable ? (
          <Button
            look="icon"
            data-mobile-touch=""
            label={t.status === "completed" ? "Start seeding" : "Start"}
            icon={<I.Play />}
            onClick={() => api.resume(t.id)}
          />
        ) : stoppable ? (
          <Button
            look="icon"
            data-mobile-touch=""
            label={t.status === "seeding" ? "Stop seeding" : "Stop"}
            icon={<I.Pause />}
            onClick={() => api.pause(t.id)}
          />
        ) : (
          <Button look="icon" data-mobile-touch="" label="Show in folder" icon={<I.Folder />} onClick={() => openOrSay(t.id, true).catch(() => {})} />
        )}
        <Button look="icon" data-mobile-touch="" label="More" icon={<I.More size={18} />} onClick={onMore} />
      </div>
    </div>
  );
}

/** Right-click menu (Figma 175016-7805): Show in folder | Stop / Start | Copy magnet link | Delete…. */
function TorrentMenu({
  task,
  tasks,
  x,
  y,
  openWindow,
  onDetails,
  onDelete,
  onClose,
}: {
  task: Task;
  tasks: Task[];
  x: number;
  y: number;
  openWindow: (id: string) => void;
  onDetails?: () => void;
  onDelete: (t: Task[]) => void;
  onClose: () => void;
}) {
  const many = tasks.length > 1;
  const done = task.status === "completed" || task.status === "seeding";
  const startable = tasks.filter((t) => t.status === "paused" || t.status === "failed" || t.status === "completed");
  const stoppable = tasks.filter((t) => t.status === "downloading" || t.status === "seeding" || t.status === "queued");
  const run = (f: () => unknown) => () => {
    f();
    onClose();
  };
  return (
    <ExplorerMenu x={x} y={y} onClose={onClose}>
      {many && <MenuGroupHeader>{tasks.length} torrents</MenuGroupHeader>}
      {!many && onDetails && (
        <MenuItem icon={<I.Info />} onClick={run(onDetails)}>
          Details
        </MenuItem>
      )}
      {!many && done && (
        <MenuItem icon={<I.Open />} onClick={run(() => openOrSay(task.id, false).catch(() => {}))}>
          Open
        </MenuItem>
      )}
      {!many && (
        <MenuItem icon={<I.Folder />} onClick={run(() => openOrSay(task.id, true).catch(() => {}))}>
          Show in folder
        </MenuItem>
      )}
      {!many && !done && (
        <MenuItem icon={<I.Window />} onClick={run(() => openWindow(task.id))}>
          Download window
        </MenuItem>
      )}
      {(startable.length > 0 || stoppable.length > 0) && <MenuDivider />}
      {startable.length > 0 && (
        <MenuItem icon={<I.Play />} onClick={run(() => startable.forEach((t) => api.resume(t.id)))}>
          {startable.every((t) => t.status === "completed") ? "Start seeding" : "Start"}
        </MenuItem>
      )}
      {stoppable.length > 0 && (
        <MenuItem icon={<I.Pause />} onClick={run(() => stoppable.forEach((t) => api.pause(t.id)))}>
          {stoppable.every((t) => t.status === "seeding") ? "Stop seeding" : "Stop"}
        </MenuItem>
      )}
      <MenuDivider />
      <MenuItem icon={<I.Copy />} onClick={run(() => writeText(tasks.map((t) => t.url).join("\n")))}>
        {many ? "Copy magnet links" : "Copy magnet link"}
      </MenuItem>
      <MenuDivider />
      <MenuItem icon={<I.Delete />} onClick={run(() => onDelete(tasks))}>
        Delete
      </MenuItem>
    </ExplorerMenu>
  );
}
