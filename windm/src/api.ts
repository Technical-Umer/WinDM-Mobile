import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { taskStore } from "./taskstore";

/** Error log area for a command (errors.rs; owner's areas: Downloader, Video, Torrents, Site grabber, Browser, Music). */
export function areaOf(cmd: string) {
  if (/torrent|magnet|tracker|peer/.test(cmd)) return "Torrents";
  if (/video|media|playlist|format|tools|audio/.test(cmd)) return "Video";
  if (/grab|site|svg|gif|page|pdf|png/.test(cmd)) return "Site grabber";
  if (/browser|extension/.test(cmd)) return "Browser";
  return "Downloader";
}

/** Every command goes through here: a failure is added to the Error log (no toast: the screen that called it shows
 * it), then rejected to the caller as before. */
async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await tauriInvoke<T>(cmd, args);
  } catch (e) {
    if (cmd !== "log_error") {
      const place = String(args?.url ?? args?.name ?? args?.path ?? args?.id ?? cmd);
      tauriInvoke("log_error", { area: areaOf(cmd), place, message: String(e) }).catch(() => {});
    }
    // A message's first line is for the screen; lines under it are technical detail for the Error log only (#162).
    if (typeof e === "string" && e.includes("\n")) throw e.split("\n")[0];
    throw e;
  }
}

export interface ErrorEntry {
  id: number;
  at: number;
  version: string;
  area: string;
  place: string;
  message: string;
  solvedIn: string | null;
  seenAgain: string | null;
}

export type Status = "queued" | "downloading" | "paused" | "completed" | "failed" | "seeding";

export type Kind = "file" | "video" | "social" | "torrent";

export interface Task {
  id: string;
  kind: Kind;
  quality: string | null;
  thumbnail: string | null;
  source: string | null;
  stage: string | null;
  items: number | null;
  infoHash: string | null;
  uploaded: number;
  upSpeed: number;
  peers: number | null;
  seeds: number | null;
  peersSeen: number | null;
  url: string;
  fileName: string;
  path: string;
  category: string;
  status: Status;
  downloaded: number;
  total: number | null;
  speed: number;
  error: string | null;
  connections: number;
  addedAt: number;
  completedAt: number | null;
  queue: string | null;
  speedLimitKbps: number;
  openWhenDone: boolean;
  revealWhenDone: boolean;
  shutdownWhenDone: boolean;
  clip: string | null;
  subs: string | null;
  format: string | null;
  checksum: string | null;
  /** What happened after it finished (checksum, extraction). */
  post: string | null;
  /** A torrent with a video or audio file in it (Play while downloading). */
  playable?: boolean;
}

/** Play while downloading (Round E): a video or audio file, or a torrent with one, that isn't finished yet.
 *  Video-site downloads can't (picture and sound become one file at the end), so it's hidden for them (owner). */
export function canPlay(t: Task) {
  if (t.status === "completed" || t.status === "seeding") return false;
  if (t.kind === "file") return t.category === "video" || t.category === "music";
  return t.kind === "torrent" && !!t.playable;
}

/** Extra choices from the Download video window. */
export interface VideoExtras {
  /** Stream files the browser played (Instagram), joined by WinDM. */
  streams?: string[];
  size?: number;
  clip?: string;
  subs?: string;
  format?: string;
  /** Place in a playlist: the file name starts with "07 - ". */
  number?: number;
  /** A Spotify song: its details are written into the file. */
  song?: { id: string; title: string; artists: string; album?: string; track?: number; cover?: string };
  /** The file name without extension WinDM gives it (File already exists answered), and Overwrite. */
  name?: string;
  overwrite?: boolean;
}

/** A video or song's name before it's added: WinDM's name, the "name (1)" for Rename, and the file already there. */
export interface VideoTarget {
  base: string;
  renamed: string;
  existing: Existing | null;
}

export interface PlaylistEntry {
  url: string;
  title: string;
  duration: number | null;
  uploader: string | null;
  /** Private / deleted: can't be downloaded. */
  unavailable: boolean;
}

export interface Song {
  id: string;
  title: string;
  artists: string;
  duration: number;
}

/** A file download's connections (from its resume checkpoint), for the download window. */
/** A file already in the folder under the new download's name, and the "name (1)" a rename would use. */
export interface Existing {
  name: string;
  folder: string;
  renamed: string;
}

export interface Segments {
  supportsRange: boolean;
  total: number | null;
  segments: { start: number; end: number; downloaded: number }[];
}

export interface TaskOptions {
  speedLimitKbps: number;
  rememberForSite: boolean;
  openWhenDone: boolean;
  revealWhenDone: boolean;
  shutdownWhenDone: boolean;
}

export interface Settings {
  downloadDir: string;
  connections: number;
  /** Downloads › Connections per server: all downloads from one site share these (Round J). */
  connectionsPerServer: number;
  maxConcurrent: number;
  retryMinutes: number;
  categoryFolders: boolean;
  speedLimitKbps: number;
  /** "dark" = Solid dark (default, owner 2026-11-25), "glass" = dark see-through (Mica), "light", "system". */
  theme: "dark" | "glass" | "light" | "system" | "custom";
  /** Custom theme inputs (Appearance page): #RRGGBB colors and contrast 0–100. */
  customAccent: string;
  customBackground: string;
  customContrast: number;
  /** Dialogs, small windows and pop-ups frosted (tint + blur) or solid, for every theme. */
  frostedSurfaces: boolean;
  clipboardWatch: boolean;
  uploadLimitKbps: number;
  altEnabled: boolean;
  altDownKbps: number;
  altUpKbps: number;
  publicTrackers: boolean;
  siteLimits: Record<string, number>;
  showDownloadWindow: boolean;
  /** The download window shows "Download complete" at the end (off = it closes itself). */
  showCompleteWindow: boolean;
  sortBy: "none" | "type" | "site" | "date";
  proxyMode: "system" | "none" | "custom";
  proxyUrl: string;
  extractArchives: boolean;
  /** When a new file's name is already in its folder (pop-ups plan part 4). */
  onFileExists: "ask" | "rename" | "overwrite" | "skip";
  torrentQueueing: boolean;
  maxActiveTorrents: number;
  seedRatioEnabled: boolean;
  seedRatio: number;
  seedTimeEnabled: boolean;
  seedMinutes: number;
  seedAction: "stop" | "remove";
  seedAfter: "stop" | "seed";
  /** Appearance › Font ("" = Segoe UI) and Size (100 / 112 / 125 %). */
  fontFamily: string;
  uiSize: number;
  /** Notifications while WinDM isn't on screen, and which events send one. */
  notifyWindows: boolean;
  notifyFinished: boolean;
  notifyFailed: boolean;
  notifyTorrent: boolean;
  /** Downloads: seconds without data before trying again, when all finish, remove from the list. */
  serverWaitSecs: number;
  allDoneAction: "nothing" | "sleep" | "shutdown" | "exit";
  removeFinished: "never" | "now" | "day" | "week";
  /** General › Copied links to ignore (Round H). */
  clipboardIgnore?: string[];
  /** Advanced › Browser name WinDM uses: windm, edge, chrome, firefox or custom (Round H). */
  userAgent?: string;
  userAgentCustom?: string;
  /** Advanced › Let other apps send downloads (aria2 RPC, Round H). */
  rpcEnabled?: boolean;
  rpcPort?: number;
  rpcSecret?: string;
  /** Torrents › UPnP (after a restart). */
  upnp: boolean;
  /** Torrents › Connection (all after a restart): Fixed port + its number, uTP, DHT, Local peers, Connections per torrent. */
  torrentFixedPort: boolean;
  torrentPort: number;
  torrentUtp: boolean;
  torrentDht: boolean;
  torrentLsd: boolean;
  torrentPeerLimit: number;
}

export interface AppState {
  tasks: Task[];
  settings: Settings;
  platform: string;
}

export interface Quality {
  id: string;
  label: string;
  size: number | null;
  /** Picker note, e.g. "MP4 · 60 fps". */
  note?: string;
  /** The files that get downloaded and joined (FEEDBACK #16). */
  parts?: { video: string; videoSize: number | null; audio: string | null; audioSize: number | null };
  /** The size is the site's estimate. */
  approx?: boolean;
}

export interface VideoInfo {
  title: string;
  thumbnail: string | null;
  duration: number | null;
  uploader: string | null;
  site: string | null;
  qualities: Quality[];
  audios: Quality[];
  subtitles: string[];
}

export interface LinkInfo {
  /** The link as WinDM downloads it (wrapped links unwrapped, arXiv → its PDF). */
  url: string;
  fileName: string;
  size: number | null;
  resumable: boolean;
  category: string;
}

export const api = {
  errorLog: () => invoke<ErrorEntry[]>("error_log"),
  clearErrors: (solved: boolean) => invoke("clear_errors", { solved }),
  /** Owner #145: delete single entries (Activity list when `activity`). */
  deleteLogEntries: (ids: number[], activity: boolean) => invoke("delete_log_entries", { ids, activity }),
  /** Owner #144: what happened (starts, downloads, tools, browser), not only errors. */
  activityLog: () => invoke<ErrorEntry[]>("activity_log"),
  clearActivity: () => invoke("clear_activity"),
  /** Owner Q15: everything as one text file in the download folder; returns its path. */
  exportLog: () => invoke<string>("export_log"),
  getState: () => invoke<AppState>("get_state"),
  analyzeVideo: (url: string) => invoke<VideoInfo>("analyze_video", { url }),
  addMedia: (a: {
    kind: Kind;
    url: string;
    quality: string;
    title?: string;
    thumbnail?: string;
    source?: string;
    directory?: string;
    start: boolean;
    extras?: VideoExtras;
  }) => invoke<Task>("add_media", a),
  /** The file a new download would replace (File already exists), or null when the name is free. */
  /** `except`: the download this window already started in the background (its own file doesn't count). */
  fileExists: (url: string, fileName?: string, directory?: string, except?: string) => invoke<Existing | null>("file_exists", { url, fileName, directory, except }),
  videoTarget: (url: string, quality: string, directory?: string, extras?: VideoExtras, except?: string) => invoke<VideoTarget | null>("video_target", { url, quality, directory, extras, except }),
  /** Opens a web link in the default browser (only http / https). */
  openInBrowser: (url: string) => invoke("open_in_browser", { url }),
  /** WinDM's own browser (Android BrowserActivity): downloads its pages start come back to WinDM with their cookies. */
  openBrowser: (url?: string) => invoke("open_browser_cmd", { url: url ?? null }),
  /** Settings › Advanced › Browser data: cookies, cache and site storage of WinDM's browser. */
  clearBrowserData: () => invoke("clear_browser_data"),
  speedStats: () => invoke<SpeedStats>("speed_stats"),
  listFolderGrabs: (kind: "Link Grabber" | "SVG Grabber" | "GIFs") => invoke<FolderGrab[]>("list_folder_grabs", { kind }),
  listGrabFiles: (kind: "Link Grabber" | "SVG Grabber" | "GIFs", site: string) => invoke<{ path: string; name: string; size: number; at: number }[]>("list_grab_files", { kind, site }),
  openPath: (path: string) => invoke("open_folder", { path, reveal: false }),
  renameTask: (id: string, name: string) => invoke("rename_task", { id, name }),
  windowPayload: (id: string) => invoke<unknown>("window_payload", { id }),
  listSvgGrabs: () => invoke<SvgGrabRow[]>("list_svg_grabs"),
  getSvgGrab: (id: string) => invoke<{ page: string; title: string; items: { name: string; svg: string; source: string }[]; at: number }>("get_svg_grab", { id }),
  deleteSvgGrab: (id: string) => invoke("delete_svg_grab", { id }),
  savePage: (url: string, format: "html" | "pdf" | "png") => invoke<string>("save_page", { url, format }),
  copyFilesTo: (paths: string[], dir: string) => invoke<number>("copy_files_to", { paths, dir }),
  /** `onExists`: what to do with a name already in the folder ("rename" = "name (1)", the default). */
  saveFiles: (kind: "SVG Grabber" | "Link Grabber" | "GIFs" | "GIFs & Stickers", site: string, files: { name: string; data: string; base64: boolean }[], onExists?: "rename" | "overwrite" | "skip") =>
    invoke<string>("save_files", { kind, site, files, onExists }),
  /** Which of these names are already in that folder (File already exists for saved files). */
  existingNames: (kind: "SVG Grabber" | "Link Grabber" | "GIFs" | "GIFs & Stickers", site: string, names: string[]) => invoke<Existing[]>("existing_names", { kind, site, names }),
  grabFolder: (kind: "SVG Grabber" | "Link Grabber" | "GIFs" | "GIFs & Stickers", site: string) => invoke<string>("grab_folder", { kind, site }),
  /** A folder opens; a file is shown in its folder. */
  openFolder: (path: string) => invoke("open_folder", { path, reveal: true }),
  /** Android: send files to another app through the system share sheet. */
  shareFiles: (paths: string[]) => invoke("share_files", { paths }),
  readMedia: (path: string) => invoke<string>("read_media", { path }),
  grabPage: (url: string, depth: number) => invoke<GrabResult>("grab_page", { url, depth }),
  describeLinks: (urls: string[]) => invoke<GrabbedLink[]>("describe_links", { urls }),
  torrentInspect: (src: string) => invoke<TorrentInfo>("torrent_inspect", { src }),
  addTorrent: (a: { src: string; name?: string; onlyFiles?: number[]; directory?: string; start: boolean }) => invoke<Task>("add_torrent", a),
  torrentFiles: (id: string) => invoke<TorrentFile[]>("torrent_files", { id }),
  torrentDetails: (id: string) => invoke<TorrentDetails>("torrent_details", { id }),
  torrentSetFiles: (id: string, files: number[]) => invoke("torrent_set_files", { id, files }),
  linkType: (url: string) => invoke<string>("link_type", { url }),
  resolveLink: (url: string) => invoke<{ url: string; fileName: string | null }>("resolve_link", { url }),
  grabSvgs: (url: string) => invoke<unknown>("grab_svgs", { url }),
  savedSites: () => invoke<SavedSite[]>("saved_sites"),
  siteFiles: (site: string) => invoke<SiteFile[]>("site_files", { site }),
  hideSite: (site: string) => invoke("hide_site", { site }),
  analyzeUrl: (url: string, confirmId?: string, fileName?: string) => invoke<LinkInfo>("analyze_url", { url, confirmId, fileName }),
  addTask: (a: { url: string; fileName?: string; directory?: string; connections?: number; start: boolean; checksum?: string; confirmId?: string; overwrite?: boolean }) =>
    invoke<Task>("add_task", a),
  pause: (id: string) => invoke("pause_task", { id }),
  resume: (id: string) => invoke("resume_task", { id }),
  remove: (id: string, deleteFile: boolean) => invoke("remove_task", { id, deleteFile }),
  pauseAll: () => invoke("pause_all"),
  resumeAll: () => invoke("resume_all"),
  setSettings: (settings: Settings) => invoke("set_settings", { settings }),
  open: (id: string, reveal: boolean) => invoke("open_task", { id, reveal }),
  /** Play while downloading: start-first order, then the default player opens the file once its start is there. */
  play: (id: string) => invoke("play_task", { id }),
  /** The Sign in window's answer (Round G): kept for that download in memory, then it tries again. */
  signIn: (id: string, user: string, password: string) => invoke("sign_in", { id, user, password }),
  /** Settings › Proxy login, kept encrypted with the Android Keystore: [user name, a password is saved] (never the password). */
  proxyLogin: () => invoke<[string, boolean] | null>("proxy_login"),
  /** Settings › Advanced › GoFile: whether a GoFile account token is saved (never the token), and saving it. */
  gofileToken: () => invoke<boolean>("gofile_token"),
  setGofileToken: (token: string) => invoke("set_gofile_token", { token }),
  setProxyLogin: (user: string, password: string) => invoke("set_proxy_login", { user, password }),
  /** aria2 RPC: "Ready on port 6800", or why not, or "" (off). */
  rpcState: () => invoke<string>("rpc_state"),
  missingFiles: () => invoke<string[]>("missing_files"),
  openLogFolder: () => invoke("open_log_folder"),
  listDirs: (path?: string) => invoke<string[]>("list_dirs", { path }),
  /** Whether WinDM can save into this folder (made if missing); rejects with the reason. */
  checkFolder: (path: string) => invoke("check_folder", { path }),
  /** Android: links shared to WinDM or opened with it since the last call (Share › WinDM, magnet links, .torrent files). */
  takeIncoming: () => invoke<{ kind: "torrent" | "link"; value: string }[]>("take_incoming"),
  exportSettings: (path: string, local: Record<string, string>) => invoke("export_settings", { path, local }),
  /** Returns the window's own choices from the file (localStorage keys) to put back. */
  importSettings: (path: string) => invoke<Record<string, string> | null>("import_settings", { path }),
  resetSettings: () => invoke<Settings>("reset_settings"),
  cancelQueueAction: () => invoke("cancel_queue_action"),
  taskSegments: (id: string) => invoke<Segments | null>("task_segments", { id }),
  setTaskOptions: (id: string, options: TaskOptions) => invoke("set_task_options", { id, options }),
  /** Settings open at that page ("speed" for the download limit prompt). */
  openSettingsPage: (page: string) => invoke("open_settings_page", { page }),
  setTaskUrl: (id: string, url: string) => invoke("set_task_url", { id, url }),
};

/** Merges the rows the engine changed ("tasks-patch", launch review M6) into the list. Rows that didn't change keep
 * their object, so memoized rows don't re-render. `null` = a row we don't know: fetch the whole state instead. */
export function patchTasks(list: Task[], changed: Task[]): Task[] | null {
  const byId = new Map(changed.map((t) => [t.id, t]));
  let found = 0;
  const next = list.map((t) => {
    const c = byId.get(t.id);
    if (!c) return t;
    found++;
    return c;
  });
  return found === byId.size ? next : null;
}

/** Listens to the whole list ("tasks") and to changed rows ("tasks-patch"); calls `refetch` when a patch names a row
 * this window doesn't have. Returns the unlisten function. */
export function listenTasks(set: (f: (st: AppState | null) => AppState | null) => void, refetch: () => void): () => void {
  // React may run an updater twice (StrictMode) or later than the event: ask for the whole state once, outside it.
  let fetching = false;
  const fetchOnce = () => {
    if (fetching) return;
    fetching = true;
    setTimeout(() => {
      fetching = false;
      refetch();
    }, 0);
  };
  const subs = [
    listen<Task[]>("tasks", (e) => set((st) => (st ? { ...st, tasks: e.payload } : st))),
    listen<Task[]>("tasks-patch", (e) =>
      set((st) => {
        if (!st) return st;
        const tasks = patchTasks(st.tasks, e.payload);
        if (!tasks) {
          fetchOnce();
          return st;
        }
        return { ...st, tasks };
      }),
    ),
  ];
  return () => subs.forEach((p) => p.then((f) => f()));
}

/** The main window's listener: every change goes to the task store (taskstore.ts); only changes that are more than
 * progress update the app's state, so a running download doesn't re-render the whole window (M6 part 2). */
export function listenMainTasks(set: (f: (st: AppState | null) => AppState | null) => void, refetch: () => void): () => void {
  let fetching = false;
  const fetchOnce = () => {
    if (fetching) return;
    fetching = true;
    setTimeout(() => {
      fetching = false;
      refetch();
    }, 0);
  };
  const subs = [
    listen<Task[]>("tasks", (e) => {
      taskStore.set(e.payload);
      set((st) => (st ? { ...st, tasks: e.payload } : st));
    }),
    listen<Task[]>("tasks-patch", (e) => {
      const structural = taskStore.patch(e.payload);
      if (structural === null) return fetchOnce();
      if (!structural.length) return;
      set((st) => {
        if (!st) return st;
        const tasks = patchTasks(st.tasks, structural);
        return tasks ? { ...st, tasks } : st;
      });
    }),
  ];
  return () => subs.forEach((p) => p.then((f) => f()));
}

/** A download's error as the download screens show it (device test 2026-12-10: a 403 filled the screen with a
 *  1,500-character video link). The first line only (the engine puts its technical text on the second line, for the
 *  Error log), web addresses cut to their site, and at most `max` characters. */
export function shortError(error: string | null | undefined, max = 160): string {
  const first = (error ?? "").split("\n")[0].trim() || "Unknown error";
  const noLinks = first.replace(/https?:\/\/([^\s/?#]+)[^\s]*/gi, (_, host: string) => host.replace(/^rr\d+---[^.]+\./i, ""));
  return noLinks.length > max ? `${noLinks.slice(0, max - 1).trimEnd()}…` : noLinks;
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null) return "Unknown";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export const statusLabel: Record<Status, string> = {
  queued: "Queued",
  downloading: "Downloading",
  paused: "Paused",
  completed: "Completed",
  failed: "Failed",
  seeding: "Seeding",
};

/** Numbers for the speed panel (backend stats.rs). */
export interface SpeedStats {
  samples: { t: number; down: number; up: number }[];
  downNow: number;
  upNow: number;
  peakDown: number;
  peakUp: number;
  avgDown: number;
  avgUp: number;
  hourDown: number;
  hourUp: number;
  todayDown: number;
  weekDown: number;
  weekUp: number;
  monthDown: number;
  monthUp: number;
  todayUp: number;
  downloadsRunning: number;
  torrentsRunning: number;
  connections: number;
  freeSpace: number | null;
  downloadDir: string;
}

/** A file found by the page grabber or handed over by the browser extension. */
export interface GrabbedLink {
  url: string;
  name: string;
  ext: string;
  category: string;
  size: number | null;
  page: string;
}

export interface GrabResult {
  links: GrabbedLink[];
  pages: number;
}

export interface TorrentFile {
  index: number;
  name: string;
  length: number;
  included: boolean;
  progress: number;
}

export interface TorrentDetails {
  infoHash: string;
  savePath: string;
  state: string;
  error: string | null;
  total: number;
  downloaded: number;
  uploaded: number;
  downBps: number;
  upBps: number;
  seeds: number;
  peers: number;
  peersSeen: number;
  connecting: number;
  pieces: number;
  pieceSize: number;
  havePieces: number;
  pieceMap: number[];
  private: boolean;
  comment: string | null;
  createdBy: string | null;
  creationDate: number | null;
  trackers: { url: string; public: boolean }[];
  peerList: { addr: string; client: string | null; kind: string | null; state: string; downloaded: number; uploaded: number }[];
  files: TorrentFile[];
}

export interface TorrentInfo {
  infoHash: string;
  name: string;
  total: number;
  files: TorrentFile[];
}

/** Which window handles a link: magnet/.torrent → torrents, video sites → video (the phone reads YouTube itself; androidVideoLink), else a file. */
export function linkKind(url: string): Kind {
  if (/^magnet:/i.test(url.trim()) || /\.torrent(\?|#|$)/i.test(url.trim())) return "torrent";
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "file";
  }
  // A stream's playlist (HLS .m3u8, DASH .mpd), e.g. copied from the browser's Inspect: the video window handles it
  // instead of saving the small playlist text (owner, FEEDBACK #12).
  try {
    if (/\.(m3u8|mpd)$/i.test(new URL(url).pathname)) return "video";
  } catch {
    /* not a link: handled below */
  }
  const is = (d: string) => host === d || host.endsWith("." + d);
  if (["x.com", "twitter.com", "instagram.com", "youtube.com", "youtu.be", "vimeo.com", "tiktok.com", "dailymotion.com", "dai.ly", "twitch.tv", "facebook.com", "fb.watch", "reddit.com", "redd.it", "streamable.com", "pin.it", "threads.net", "threads.com", "soundcloud.com", "bilibili.com", "open.spotify.com"].some(is)) return "video";
  if (/(^|\.)pinterest\.[a-z.]+$/.test(host) && /\/pin\//.test(new URL(url).pathname)) return "video";
  return "file";
}

export type LinkRoute = "file" | "video" | "torrent" | "site";

/** Where a pasted or copied link should open (owner §4): a website → Site grabber, a video site → the video
 *  window, magnet/.torrent → Torrents, a direct file → Download file. A link whose name has no file extension is
 *  asked about (content type) before deciding. */
export async function routeLink(url: string): Promise<LinkRoute> {
  return (await sureRoute(url)) ?? "file";
}

/** routeLink, but null when it can't tell (the link didn't answer, or answered with an error). The copied-link toast
 *  only offers links it is sure will download (owner, 2026-11-29: not for web pages such as a meeting link). */
export async function sureRoute(url: string): Promise<LinkRoute | null> {
  // A wrapped link can hide any link (a magnet, a video page…): look at the real one. arXiv codes are PDFs.
  if (isArxivCode(url)) return "file";
  // A Drive file's share link is a file (its page is HTML), FEEDBACK #33.
  if (/^https:\/\/drive\.google\.com\/(file\/d\/|open\?|uc\?)/i.test(url)) return "file";
  // File hosts' share pages are files too (links.rs resolves them): pixeldrain.com/u/<id>, gofile.io/d/<code>.
  if (/^https:\/\/(www\.)?pixeldrain\.com\/(u|l)\/[a-z0-9]+/i.test(url)) return "file";
  if (/^https:\/\/(www\.)?gofile\.io\/d\/[a-z0-9-]+/i.test(url)) return "file";
  if (isWrappedLink(url)) {
    try {
      url = (await api.resolveLink(url)).url;
    } catch {
      return null;
    }
  }
  const kind = linkKind(url);
  if (kind === "torrent") return "torrent";
  if (kind === "video" || kind === "social") return "video";
  let last = "";
  try {
    last = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  } catch {
    return null;
  }
  if (/\.[a-z0-9]{1,5}$/i.test(last) && !/\.(html?|xhtml|php\d?|aspx?|jsp|cfm|shtml)$/i.test(last)) return "file";
  // can't tell (null): routeLink opens the Download file window, which shows what the server says
  const type = await api.linkType(url).catch(() => "");
  if (!type) return null;
  return type === "text/html" || type === "application/xhtml+xml" ? "site" : "file";
}

export function isUrl(text: string) {
  return /^(https?:\/\/|magnet:\?)\S+$/i.test(text.trim()) || isWrappedLink(text) || /^arxiv:\S+$/i.test(text.trim());
}

export function formatDuration(sec: number | null) {
  if (!sec) return "";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

export function timeLeft(t: Task) {
  if (t.status !== "downloading" || !t.total || t.speed <= 0) return "";
  const s = Math.round((t.total - t.downloaded) / t.speed);
  if (s < 60) return `${s} s left`;
  if (s < 3600) return `${Math.floor(s / 60)} min left`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min left`;
}

/** A folder inside `<Download folder>\WinDM` (owner, 2026-11-28), e.g. windmPath(dir, "Downloader", "Video"). */
export function windmPath(downloadDir: string, ...parts: string[]) {
  const sep = downloadDir.includes("/") && !downloadDir.includes("\\") ? "/" : "\\";
  const base = downloadDir.replace(/[\\/]+$/, "");
  // Android: a download folder already called WinDM is the root itself (same rule as engine::windm_root_in).
  const isRoot = sep === "/" && /(^|\/)WinDM$/i.test(base);
  return (isRoot ? [base, ...parts] : [base, "WinDM", ...parts]).join(sep);
}
/** Where a download of this type goes: WinDM\Downloader\<type> (same names as the backend's folders). */
export function typeFolder(downloadDir: string, category: string) {
  const name: Record<string, string> = { video: "Video", music: "Music", documents: "Documents", compressed: "Compressed", programs: "Programs", images: "Images" };
  return windmPath(downloadDir, "Downloader", name[category] ?? "Other");
}

/** A folder as people know it on the phone: "Download/WinDM/…" instead of "/storage/emulated/0/Download/WinDM/…". */
export function phonePath(path: string): string {
  return path.replace(/^\/storage\/emulated\/0\//, "").replace(/^\/sdcard\//, "");
}

/** A download's folder for "Save to", without its file name (owner, 2026-12-25: a finished video's whole name made
 *  the row three lines; the name is at the top of the dialog already). A file's or torrent's path ends with its name;
 *  a video's does once it's finished (before, it's the folder). */
export function saveFolder(t: { kind: Kind; path: string; fileName: string }): string {
  const last = t.path.split(/[\\/]/).pop() ?? "";
  const named = t.kind === "file" || t.kind === "torrent" || (!!t.fileName && last === t.fileName);
  return phonePath(named ? t.path.replace(/[\\/][^\\/]*$/, "") : t.path);
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Adds https:// to a pasted address that has no scheme ("www.instagram.com/reel/…"). */
/** v1.6: thunder:// flashget:// qqdl:// links and arXiv paper numbers (arxiv:1706.03762, hep-th/9901001). */
export function isWrappedLink(text: string) {
  return /^(thunder|flashget|qqdl):\/\/\S+$/i.test(text.trim());
}
export function isArxivCode(text: string) {
  return /^(arxiv:)?(\d{2}(0[1-9]|1[0-2])\.\d{4,5}|[a-z]+(-[a-z]+)*(\.[A-Z]{2})?\/\d{2}(0[1-9]|1[0-2])\d{3})(v\d+)?$/i.test(text.trim());
}

export function normalizeUrl(text: string) {
  const t = text.trim();
  if (isArxivCode(t)) return t;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return t;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/|\?|#|$)/.test(t)) return `https://${t}`;
  return t;
}

/** Sites whose videos download through WinDM's browser (they need a login or block apps): the page plays the video,
 *  and its Download video button catches it (BrowserActivity, sites::caught_doc). */
const BROWSER_VIDEO_SITES: Record<string, string> = {
  "instagram.com": "Instagram",
  "facebook.com": "Facebook",
  "fb.watch": "Facebook",
  "tiktok.com": "TikTok",
  "threads.net": "Threads",
  "threads.com": "Threads",
  "linkedin.com": "LinkedIn",
  // Reddit answers apps with a bot check (device test 2026-12-25); its pages play in a browser. v.redd.it is read.
  "reddit.com": "Reddit",
  "redd.it": "Reddit",
};

/**
 * What the Android app can do with a video link. It reads YouTube (a video that is part of a playlist opens as that
 * one video), Dailymotion, Vimeo, Streamable, Pinterest, Reddit's video server (v.redd.it) and X itself (media.rs,
 * sites.rs; keep in step with `sites::site_of`). Reddit posts, Instagram, Facebook, TikTok and the like open in WinDM's
 * browser (`browser`: the site's name).
 */
export function androidVideoLink(url: string): { ok: true; url: string } | { ok: false; browser?: string } {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false };
  const host = u.hostname.toLowerCase().replace(/^(www|m|music|mobile|old|new)\./, "");
  const path = u.pathname;
  const yes = { ok: true as const, url };
  if (host === "youtu.be") return yes;
  if (host === "youtube.com") {
    const v = u.searchParams.get("v");
    if (path === "/watch" && v) return { ok: true, url: `https://www.youtube.com/watch?v=${encodeURIComponent(v)}` };
    if (/^\/(shorts|embed|live)\/[^/]+/.test(path)) return yes;
    return { ok: false };
  }
  if ((host === "dailymotion.com" || host === "geo.dailymotion.com") && (/^\/video\/[a-z0-9]+/i.test(path) || u.searchParams.has("video"))) return yes;
  if (host === "dai.ly" && /^\/[a-z0-9]+/i.test(path)) return yes;
  if ((host === "vimeo.com" || host === "player.vimeo.com") && /\/\d{5,}(\/|$)/.test(path)) return yes;
  if (host === "streamable.com" && /^\/(e\/|o\/|s\/)?[a-z0-9]+/i.test(path)) return yes;
  if (host === "pin.it" && path.length > 1) return yes;
  if (/(^|\.)pinterest\.[a-z.]+$/.test(host) && /\/pin\/[^/]+/.test(path)) return yes;
  if (host === "v.redd.it" && path.length > 1) return yes;
  if (["x.com", "twitter.com", "fxtwitter.com", "vxtwitter.com", "fixupx.com"].includes(host) && /\/status(es)?\/\d+/.test(path)) return yes;
  const browser = Object.entries(BROWSER_VIDEO_SITES).find(([d]) => host === d || host.endsWith("." + d));
  if (browser) return { ok: false, browser: browser[1] };
  return { ok: false };
}

/** One past SVG grab (Site grabber > SVGs table). */
export interface SvgGrabRow {
  id: string;
  page: string;
  title: string;
  site: string;
  count: number;
  size: number;
  at: number;
}

/** A site in the Site grabber's sidebar: everything saved from it in the three folders. */
export interface SavedSite {
  site: string;
  count: number;
  size: number;
  at: number;
}

/** A file saved from a site, with the folder it's in. */
export interface SiteFile {
  path: string;
  name: string;
  size: number;
  at: number;
  kind: "Link Grabber" | "SVG Grabber" | "GIFs";
}

/** One site folder in WinDM\Link Grabber (Site grabber > Links & images table). */
export interface FolderGrab {
  site: string;
  folder: string;
  count: number;
  size: number;
  at: number;
}

