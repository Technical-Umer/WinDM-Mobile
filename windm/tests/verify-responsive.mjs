import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WINDM_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(WINDM_DIR, "dist");
const VITE_BIN = path.join(WINDM_DIR, "node_modules", "vite", "bin", "vite.js");
// PREVIEW_PORT: another port, to run several --viewport=… side by side.
const PREVIEW_PORT = Number(process.env.PREVIEW_PORT) || 4173;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}/`;

const VIEWPORTS = [
  { name: "mobile-360", width: 360, height: 780, platform: "android", isMobile: true },
  { name: "mobile-384-s23", width: 384, height: 823, platform: "android", isMobile: true },
  { name: "mobile-412", width: 412, height: 915, platform: "android", isMobile: true },
  { name: "mobile-823-land", width: 823, height: 384, platform: "android", isMobile: true },
  { name: "tablet-1280-land", width: 1280, height: 800, platform: "android", isMobile: false },
];

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    // Linux / macOS / CI: the Chromium Playwright installed, then a system Chrome or Chromium.
    (() => {
      try {
        return chromium.executablePath();
      } catch {
        return undefined;
      }
    })(),
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`No Chromium executable found. Checked: ${candidates.join(", ")}`);
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for Vite preview at ${url}`);
}

function startPreviewServer() {
  if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
    throw new Error(`Missing ${path.join(DIST_DIR, "index.html")}. Run "npm run build" in windm/ first.`);
  }
  if (!fs.existsSync(VITE_BIN)) {
    throw new Error(`Missing Vite binary at ${VITE_BIN}.`);
  }
  const child = spawn(
    process.execPath,
    [VITE_BIN, "preview", "--port", String(PREVIEW_PORT), "--strictPort", "--host", "127.0.0.1"],
    { cwd: WINDM_DIR, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );
  let logs = "";
  child.stdout?.on("data", (d) => (logs += d.toString()));
  child.stderr?.on("data", (d) => (logs += d.toString()));
  return {
    child,
    getLogs: () => logs,
    stop: () =>
      new Promise((resolve) => {
        if (child.killed || child.exitCode !== null) return resolve();
        child.once("exit", () => resolve());
        child.kill("SIGTERM");
        setTimeout(() => {
          if (child.exitCode === null) {
            try {
              child.kill("SIGKILL");
            } catch {
              // ignore
            }
          }
          resolve();
        }, 2000);
      }),
  };
}

/**
 * Browser-side Tauri v2 mock injected before any application scripts execute.
 * Covers all commands in src/api.ts and @tauri-apps/* plugins.
 */
function installTauriMock({ platform }) {
  const now = Date.now();
  const TINY_PNG_DATA_URL =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVQI12NgQAP///8PAA8AAf8B/w8DAAAAAElFTkSuQmCC";
  const TINY_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="#0078d4"><circle cx="12" cy="12" r="10"/></svg>';
  const TINY_SVG_2 =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" stroke="#ffffff" fill="none" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

  const state = {
    platform,
    settings: {
      downloadDir: "/storage/emulated/0/Download",
      connections: 8,
      connectionsPerServer: 8,
      maxConcurrent: 3,
      retryMinutes: 5,
      categoryFolders: true,
      speedLimitKbps: 0,
      scheduleStartEnabled: false,
      scheduleStart: "02:00",
      scheduleStopEnabled: false,
      scheduleStop: "06:00",
      theme: "dark",
      customAccent: "#0078d4",
      customBackground: "#191A22",
      customContrast: 30,
      frostedSurfaces: true,
      clipboardWatch: false,
      uploadLimitKbps: 0,
      altEnabled: false,
      altDownKbps: 512,
      altUpKbps: 128,
      altScheduleEnabled: false,
      altFrom: "09:00",
      altTo: "17:00",
      altDays: "weekdays",
      publicTrackers: true,
      siteLimits: {},
      showDownloadWindow: true,
      showCompleteWindow: true,
      sortBy: "none",
      proxyMode: "system",
      proxyUrl: "",
      extractArchives: true,
      confirmBrowserDownloads: true,
      onFileExists: "ask",
      torrentQueueing: true,
      maxActiveTorrents: 3,
      seedRatioEnabled: false,
      seedRatio: 1.5,
      seedTimeEnabled: false,
      seedMinutes: 60,
      seedAction: "stop",
      seedAfter: "seed",
      youtubeCookiesOnBlock: false,
      fontFamily: "",
      uiSize: 100,
      notifyWindows: true,
      notifyFinished: true,
      notifyFailed: true,
      notifyTorrent: true,
      notifyQueue: true,
      notifyNeedsYou: true,
      startWithWindows: false,
      closeAction: "tray",
      serverWaitSecs: 30,
      keepAwake: true,
      allDoneAction: "nothing",
      removeFinished: "never",
      musicFormat: "mp3",
      playlistFolder: true,
      coverTags: true,
      browserTakeover: true,
      videoButton: true,
      skipSites: ["localhost"],
      clipboardIgnore: [],
      userAgent: "windm",
      userAgentCustom: "",
      browserTypes: [],
      browserMinKb: 0,
      upnp: true,
      torrentFixedPort: false,
      torrentPort: 51413,
      torrentUtp: true,
      torrentDht: true,
      torrentLsd: true,
      torrentPeerLimit: 60,
    },
    tasks: [
      {
        id: "dl-1",
        kind: "file",
        quality: null,
        thumbnail: null,
        source: null,
        stage: "Downloading",
        items: null,
        infoHash: null,
        uploaded: 0,
        upSpeed: 0,
        peers: null,
        seeds: null,
        peersSeen: null,
        url: "https://releases.ubuntu.com/24.04/ubuntu-24.04.1-desktop-amd64.iso",
        fileName: "ubuntu-24.04.1-desktop-amd64.iso",
        path: "/storage/emulated/0/Download/WinDM/Downloader/Programs/ubuntu-24.04.1-desktop-amd64.iso",
        category: "programs",
        status: "downloading",
        downloaded: 2147483648,
        total: 6186598400,
        speed: 12582912,
        error: null,
        connections: 8,
        addedAt: now - 120_000,
        completedAt: null,
        queue: null,
        speedLimitKbps: 0,
        openWhenDone: false,
        revealWhenDone: false,
        shutdownWhenDone: false,
        clip: null,
        subs: null,
        format: null,
        checksum: null,
        post: null,
      },
      {
        id: "dl-2",
        kind: "file",
        quality: null,
        thumbnail: null,
        source: null,
        stage: null,
        items: null,
        infoHash: null,
        uploaded: 0,
        upSpeed: 0,
        peers: null,
        seeds: null,
        peersSeen: null,
        url: "https://cdn.example.com/design-system-assets-v2.zip",
        fileName: "design-system-assets-v2.zip",
        path: "/storage/emulated/0/Download/WinDM/Downloader/Compressed/design-system-assets-v2.zip",
        category: "compressed",
        status: "completed",
        downloaded: 154829100,
        total: 154829100,
        speed: 0,
        error: null,
        connections: 4,
        addedAt: now - 600_000,
        completedAt: now - 300_000,
        queue: null,
        speedLimitKbps: 0,
        openWhenDone: false,
        revealWhenDone: false,
        shutdownWhenDone: false,
        clip: null,
        subs: null,
        format: null,
        checksum: null,
        post: "Extracted to design-system-assets-v2",
      },
      {
        id: "dl-3",
        kind: "file",
        quality: null,
        thumbnail: null,
        source: null,
        stage: null,
        items: null,
        infoHash: null,
        uploaded: 0,
        upSpeed: 0,
        peers: null,
        seeds: null,
        peersSeen: null,
        url: "https://reports.example.org/quarterly-report-2026-final.pdf",
        fileName: "quarterly-report-2026-final.pdf",
        path: "/storage/emulated/0/Download/WinDM/Downloader/Documents/quarterly-report-2026-final.pdf",
        category: "documents",
        status: "failed",
        downloaded: 4200000,
        total: 12500000,
        speed: 0,
        error: "Connection timed out after 30s",
        connections: 2,
        addedAt: now - 900_000,
        completedAt: null,
        queue: null,
        speedLimitKbps: 0,
        openWhenDone: false,
        revealWhenDone: false,
        shutdownWhenDone: false,
        clip: null,
        subs: null,
        format: null,
        checksum: null,
        post: null,
      },
      {
        id: "dl-4",
        kind: "video",
        quality: "1080",
        thumbnail: null,
        source: "YouTube",
        stage: null,
        items: null,
        infoHash: null,
        uploaded: 0,
        upSpeed: 0,
        peers: null,
        seeds: null,
        peersSeen: null,
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        fileName: "Rust Conf 2026 Keynote.mp4",
        path: "/storage/emulated/0/Download/WinDM/Downloader/Video/Rust Conf 2026 Keynote.mp4",
        category: "video",
        status: "paused",
        downloaded: 180000000,
        total: 420000000,
        speed: 0,
        error: null,
        connections: 1,
        addedAt: now - 1_500_000,
        completedAt: null,
        queue: null,
        speedLimitKbps: 1024,
        openWhenDone: false,
        revealWhenDone: false,
        shutdownWhenDone: false,
        clip: null,
        subs: "en",
        format: "mp4",
        checksum: null,
        post: null,
        playable: true,
      },
      // A finished video with a long title (owner, 2026-12-25): its details show 3 words and the folder only.
      {
        id: "dl-5",
        kind: "video",
        quality: "best",
        thumbnail: null,
        source: null,
        stage: null,
        items: null,
        infoHash: null,
        uploaded: 0,
        upSpeed: 0,
        peers: null,
        seeds: null,
        peersSeen: null,
        url: "https://www.facebook.com/watch/?v=1",
        fileName: "He gets a big surprise but at what cost Katie Facebook.mp4",
        path: "/storage/emulated/0/Download/WinDM/Downloader/Video/He gets a big surprise but at what cost Katie Facebook.mp4",
        category: "video",
        status: "completed",
        downloaded: 1900000,
        total: 1900000,
        speed: 0,
        error: null,
        connections: 1,
        addedAt: now - 600_000,
        completedAt: now - 500_000,
        queue: null,
        speedLimitKbps: 0,
        openWhenDone: false,
        revealWhenDone: false,
        shutdownWhenDone: false,
        clip: null,
        subs: null,
        format: null,
        checksum: null,
        post: null,
      },
      {
        id: "tor-1",
        kind: "torrent",
        quality: null,
        thumbnail: null,
        source: null,
        stage: "Downloading",
        items: null,
        infoHash: "abcdef1234567890abcdef1234567890abcdef12",
        uploaded: 320000000,
        upSpeed: 1250000,
        peers: 18,
        seeds: 42,
        peersSeen: 65,
        url: "magnet:?xt=urn:btih:abcdef1234567890abcdef1234567890abcdef12&dn=Fedora-Workstation-Live-41",
        fileName: "Fedora-Workstation-Live-x86_64-41",
        path: "/storage/emulated/0/Download/WinDM/Torrents/Fedora-Workstation-Live-x86_64-41",
        category: "programs",
        status: "downloading",
        downloaded: 950000000,
        total: 2450000000,
        speed: 8400000,
        error: null,
        connections: 18,
        addedAt: now - 300_000,
        completedAt: null,
        queue: null,
        speedLimitKbps: 0,
        openWhenDone: false,
        revealWhenDone: false,
        shutdownWhenDone: false,
        clip: null,
        subs: null,
        format: null,
        checksum: null,
        post: null,
        playable: true,
      },
      {
        id: "tor-2",
        kind: "torrent",
        quality: null,
        thumbnail: null,
        source: null,
        stage: null,
        items: null,
        infoHash: "1234567890abcdef1234567890abcdef12345678",
        uploaded: 6800000000,
        upSpeed: 420000,
        peers: 6,
        seeds: 15,
        peersSeen: 21,
        url: "magnet:?xt=urn:btih:1234567890abcdef1234567890abcdef12345678&dn=Blender-4.3-Open-Movie-Assets",
        fileName: "Blender-4.3-Open-Movie-Assets",
        path: "/storage/emulated/0/Download/WinDM/Torrents/Blender-4.3-Open-Movie-Assets",
        category: "video",
        status: "seeding",
        downloaded: 4100000000,
        total: 4100000000,
        speed: 0,
        error: null,
        connections: 6,
        addedAt: now - 7_200_000,
        completedAt: now - 3_600_000,
        queue: null,
        speedLimitKbps: 0,
        openWhenDone: false,
        revealWhenDone: false,
        shutdownWhenDone: false,
        clip: null,
        subs: null,
        format: null,
        checksum: null,
        post: null,
        playable: true,
      },
      {
        id: "tor-3",
        kind: "torrent",
        quality: null,
        thumbnail: null,
        source: null,
        stage: null,
        items: null,
        infoHash: "fedcba0987654321fedcba0987654321fedcba09",
        uploaded: 45000000,
        upSpeed: 0,
        peers: 0,
        seeds: 0,
        peersSeen: 12,
        url: "magnet:?xt=urn:btih:fedcba0987654321fedcba0987654321fedcba09&dn=ArchLinux-2026.12.01-x86_64.iso",
        fileName: "ArchLinux-2026.12.01-x86_64.iso",
        path: "/storage/emulated/0/Download/WinDM/Torrents/ArchLinux-2026.12.01-x86_64.iso",
        category: "programs",
        status: "paused",
        downloaded: 250000000,
        total: 1100000000,
        speed: 0,
        error: null,
        connections: 0,
        addedAt: now - 10_800_000,
        completedAt: null,
        queue: null,
        speedLimitKbps: 0,
        openWhenDone: false,
        revealWhenDone: false,
        shutdownWhenDone: false,
        clip: null,
        subs: null,
        format: null,
        checksum: null,
        post: null,
      },
    ],
  };

  let errors = [
    {
      id: 101,
      at: now - 180_000,
      version: "1.9.41",
      area: "Downloader",
      place: "https://reports.example.org/quarterly-report-2026-final.pdf",
      message: "Connection timed out while waiting for server response after 30 seconds.",
      solvedIn: null,
      seenAgain: "1.9.38",
    },
    {
      id: 102,
      at: now - 540_000,
      version: "1.9.41",
      area: "Video",
      place: "https://example.com/watch?v=test",
      message: "Video stream returned HTTP 403 Forbidden; retrying with cookies.",
      solvedIn: null,
      seenAgain: null,
    },
    {
      id: 99,
      at: now - 86_400_000,
      version: "1.9.40",
      area: "Torrents",
      place: "Fedora-Workstation-Live-x86_64-41",
      message: "Tracker announce failed temporarily; switched to DHT peer discovery.",
      solvedIn: "1.9.41",
      seenAgain: null,
    },
  ];

  let activity = [
    {
      id: 201,
      at: now - 60_000,
      version: "1.9.41",
      area: "Downloader",
      place: "ubuntu-24.04.1-desktop-amd64.iso",
      message: "Started download with 8 connections.",
      solvedIn: null,
      seenAgain: null,
    },
    {
      id: 202,
      at: now - 300_000,
      version: "1.9.41",
      area: "Torrents",
      place: "Blender-4.3-Open-Movie-Assets",
      message: "Download completed; seeding to 6 peers.",
      solvedIn: null,
      seenAgain: null,
    },
  ];

  const savedSites = [
    { site: "example.com", count: 3, size: 425000, at: now - 1_200_000 },
    { site: "github.com", count: 2, size: 128000, at: now - 7_200_000 },
  ];

  const svgGrab = {
    page: "https://example.com/icons",
    title: "Example Icons",
    at: now - 100_000,
    items: [
      { name: "logo.svg", svg: TINY_SVG, source: "inline" },
      { name: "arrow.svg", svg: TINY_SVG_2, source: "img" },
    ],
  };

  const grabbedLinks = [
    { url: "https://example.com/assets/hero.png", name: "hero.png", ext: "png", category: "images", size: 245760, page: "https://example.com" },
    { url: "https://example.com/docs/handbook.pdf", name: "handbook.pdf", ext: "pdf", category: "documents", size: 1843200, page: "https://example.com" },
    { url: "https://example.com/media/demo.mp4", name: "demo.mp4", ext: "mp4", category: "video", size: 12582912, page: "https://example.com" },
    { url: "https://example.com/files/sdk.zip", name: "sdk.zip", ext: "zip", category: "compressed", size: 4194304, page: "https://example.com" },
  ];

  const callbacks = new Map();
  const listeners = new Map();
  let nextCbId = 1;

  function registerCallback(cb, once = false) {
    const id = nextCbId++;
    callbacks.set(id, (data) => {
      if (once) callbacks.delete(id);
      return cb && cb(data);
    });
    return id;
  }
  function unregisterCallback(id) {
    callbacks.delete(id);
  }
  function runCallback(id, data) {
    const cb = callbacks.get(id);
    if (cb) cb(data);
  }
  function emitEvent(event, payload) {
    const list = listeners.get(event) || [];
    for (const handlerId of [...list]) {
      runCallback(handlerId, { event, id: handlerId, payload });
    }
  }

  window.__TAURI_INTERNALS__ = window.__TAURI_INTERNALS__ || {};
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = window.__TAURI_EVENT_PLUGIN_INTERNALS__ || {};
  window.isTauri = true;

  window.__TAURI_INTERNALS__.metadata = {
    currentWindow: { label: "main" },
    currentWebview: { windowLabel: "main", label: "main" },
  };
  window.__TAURI_INTERNALS__.transformCallback = registerCallback;
  window.__TAURI_INTERNALS__.unregisterCallback = unregisterCallback;
  window.__TAURI_INTERNALS__.runCallback = runCallback;
  window.__TAURI_INTERNALS__.callbacks = callbacks;
  window.__TAURI_INTERNALS__.convertFileSrc = (filePath, protocol = "asset") =>
    `http://${protocol}.localhost/${encodeURIComponent(filePath)}`;
  window.__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener = (_event, id) => {
    unregisterCallback(id);
  };

  let nextTaskId = 10;

  window.__TAURI_INTERNALS__.invoke = async (cmd, args = {}) => {
    switch (cmd) {
      case "plugin:event|listen": {
        const arr = listeners.get(args.event) || [];
        arr.push(args.handler);
        listeners.set(args.event, arr);
        return args.handler;
      }
      case "plugin:event|unlisten": {
        const arr = listeners.get(args.event);
        if (arr) {
          const idx = arr.indexOf(args.eventId);
          if (idx !== -1) arr.splice(idx, 1);
        }
        return null;
      }
      case "plugin:event|emit":
      case "plugin:event|emit_to": {
        emitEvent(args.event, args.payload);
        return null;
      }
      case "plugin:app|version":
        return "1.9.41";
      case "plugin:window|is_maximized":
      case "plugin:window|is_fullscreen":
        return false;
      case "plugin:window|is_focused":
        return true;
      case "plugin:window|inner_position":
        return { x: 0, y: 0 };
      case "plugin:window|scale_factor":
        return 1;
      case "plugin:window|minimize":
      case "plugin:window|toggle_maximize":
      case "plugin:window|close":
      case "plugin:window|destroy":
      case "plugin:window|show":
      case "plugin:window|hide":
      case "plugin:window|set_focus":
      case "plugin:window|set_theme":
      case "plugin:window|set_title":
      case "plugin:window|set_size":
      case "plugin:webview|set_webview_zoom":
      case "plugin:webview|set_webview_focus":
        return null;
      case "plugin:webview|webview_position":
        return { x: 0, y: 0 };
      case "plugin:webview|webview_size":
        return { width: window.innerWidth, height: window.innerHeight };
      case "plugin:clipboard-manager|read_text":
        return "";
      case "plugin:clipboard-manager|write_text":
        return null;
      case "plugin:dialog|open":
      case "plugin:dialog|save":
        return null;

      case "get_state":
        return structuredClone(state);
      case "set_settings":
        if (args.settings) state.settings = { ...args.settings };
        return null;
      case "reset_settings":
        return structuredClone(state.settings);
      case "error_log":
        return structuredClone(errors);
      case "activity_log":
        return structuredClone(activity);
      case "clear_errors":
        errors = errors.filter((e) => (args.solved ? !e.solvedIn : !!e.solvedIn));
        return null;
      case "clear_activity":
        activity = [];
        return null;
      case "delete_log_entries": {
        const ids = new Set(args.ids || []);
        if (args.activity) activity = activity.filter((x) => !ids.has(x.id));
        else errors = errors.filter((x) => !ids.has(x.id));
        return null;
      }
      case "export_log":
        return "/storage/emulated/0/Download/WinDM-log.txt";
      case "log_error":
        return null;
      case "missing_files":
        return [];
      case "saved_sites":
        return structuredClone(savedSites);
      case "site_files":
        return [
          { path: "/storage/emulated/0/Download/WinDM/Link Grabber/example.com/example.com-page.png", name: "example.com-page.png", size: 120400, at: now - 100_000, kind: "Link Grabber" },
          { path: "/storage/emulated/0/Download/WinDM/SVG Grabber/example.com/logo.svg", name: "logo.svg", size: 1240, at: now - 200_000, kind: "SVG Grabber" },
          { path: "/storage/emulated/0/Download/WinDM/Link Grabber/example.com/handbook.pdf", name: "handbook.pdf", size: 303360, at: now - 300_000, kind: "Link Grabber" },
        ];
      case "hide_site":
        return null;
      case "read_media":
        return String(args.path || "").toLowerCase().endsWith(".svg")
          ? `data:image/svg+xml;base64,${btoa(TINY_SVG)}`
          : TINY_PNG_DATA_URL;
      case "grab_page":
        return { pages: 2, links: structuredClone(grabbedLinks) };
      case "describe_links":
        return structuredClone(grabbedLinks);
      case "grab_svgs":
        return structuredClone(svgGrab);
      case "grab_folder":
        return `/storage/emulated/0/Download/WinDM/${args.kind || "Link Grabber"}\\${args.site || "example.com"}`;
      case "save_page":
        return `/storage/emulated/0/Download/WinDM/Link Grabber/example.com/page.html`;
      case "save_files":
        return "/storage/emulated/0/Download/WinDM/SVG Grabber/example.com";
      case "existing_names":
        return [];
      case "list_svg_grabs":
        return [{ id: "svg-1", page: svgGrab.page, title: svgGrab.title, site: "example.com", count: 2, size: 512, at: svgGrab.at }];
      case "get_svg_grab":
        return structuredClone(svgGrab);
      case "delete_svg_grab":
      case "copy_files_to":
      case "open_folder":
      case "open_log_folder":
      case "open_in_browser":
      case "open_task":
      case "play_task":
      case "open_default_apps":
      case "open_settings_page":
      case "window_ready":
      case "flyout_done":
      case "hide_flyouts":
      case "confirm_download":
      case "answer_exists":
      case "cancel_queue_action":
      case "app_update_check":
      case "app_update_download":
      case "app_update_install":
        return null;
      case "open_flyout":
        return true;
      case "open_add_window":
      case "open_video_window":
      case "open_playlist_window":
      case "open_spotify_window":
      case "open_download_window":
        return null;
      case "speed_stats":
        return {
          samples: Array.from({ length: 12 }, (_, idx) => ({
            t: now - (11 - idx) * 300_000,
            down: (idx % 4 + 2) * 1_500_000,
            up: (idx % 3 + 1) * 350_000,
          })),
          downNow: 12582912 + 8400000,
          upNow: 1250000 + 420000,
          peakDown: 24000000,
          peakUp: 2400000,
          avgDown: 9500000,
          avgUp: 720000,
          hourDown: 12_500_000_000,
          hourUp: 1_800_000_000,
          todayDown: 28_400_000_000,
          todayUp: 4_200_000_000,
          weekDown: 96_000_000_000,
          weekUp: 15_000_000_000,
          monthDown: 320_000_000_000,
          monthUp: 42_000_000_000,
          downloadsRunning: 1,
          torrentsRunning: 2,
          connections: 32,
          freeSpace: 185_000_000_000,
          downloadDir: state.settings.downloadDir,
        };
      case "task_segments":
        return {
          supportsRange: true,
          total: 6186598400,
          segments: [
            { start: 0, end: 1546649599, downloaded: 1546649600 },
            { start: 1546649600, end: 3093299199, downloaded: 600834048 },
            { start: 3093299200, end: 4639948799, downloaded: 0 },
            { start: 4639948800, end: 6186598399, downloaded: 0 },
          ],
        };
      case "torrent_details":
        return {
          infoHash: "abcdef1234567890abcdef1234567890abcdef12",
          savePath: "/storage/emulated/0/Download/WinDM/Torrents/Fedora-Workstation-Live-x86_64-41",
          state: "Downloading",
          error: null,
          total: 2450000000,
          downloaded: 950000000,
          uploaded: 320000000,
          downBps: 8400000,
          upBps: 1250000,
          seeds: 42,
          peers: 18,
          peersSeen: 65,
          connecting: 3,
          pieces: 1000,
          pieceSize: 2450000,
          havePieces: 388,
          pieceMap: Array.from({ length: 40 }, (_, i) => (i < 16 ? 1 : i < 20 ? 0.5 : 0)),
          private: false,
          comment: "Official Fedora 41 release",
          createdBy: "mktorrent 1.1",
          creationDate: Math.floor((now - 86_400_000) / 1000),
          trackers: [
            { url: "udp://tracker.fedoraproject.org:6969/announce", public: false },
            { url: "udp://tracker.opentrackr.org:1337/announce", public: true },
          ],
          peerList: [
            { addr: "198.51.100.14:51413", client: "qBittorrent 5.0", kind: "utp", state: "Downloading", downloaded: 420_000_000, uploaded: 95_000_000 },
            { addr: "203.0.113.88:6881", client: "libtorrent 2.0", kind: "tcp", state: "Seeding", downloaded: 310_000_000, uploaded: 140_000_000 },
            { addr: "192.0.2.42:49152", client: "Transmission 4.0", kind: "utp", state: "Connected", downloaded: 220_000_000, uploaded: 85_000_000 },
          ],
          files: [
            { index: 0, name: "Fedora-Workstation-Live-x86_64-41-1.4.iso", length: 2440000000, included: true, progress: 945000000 },
            { index: 1, name: "Fedora-Workstation-41-1.4-x86_64-CHECKSUM", length: 10000000, included: true, progress: 5000000 },
          ],
        };
      case "torrent_files":
        return [
          { index: 0, name: "Fedora-Workstation-Live-x86_64-41-1.4.iso", length: 2440000000, included: true, progress: 945000000 },
          { index: 1, name: "Fedora-Workstation-41-1.4-x86_64-CHECKSUM", length: 10000000, included: true, progress: 5000000 },
        ];
      case "torrent_inspect":
        return {
          infoHash: "9988776655443322110099887766554433221100",
          name: "Debian-12.8-netinst-amd64",
          total: 660_000_000,
          files: [
            { index: 0, name: "debian-12.8.0-amd64-netinst.iso", length: 659_900_000, included: true, progress: 0 },
            { index: 1, name: "SHA256SUMS", length: 100_000, included: true, progress: 0 },
          ],
        };
      case "torrent_set_files":
        return null;
      case "analyze_url": {
        const u = String(args.url || "https://example.com/setup.exe");
        const name = u.split("/").pop()?.split("?")[0] || "setup-bundle.exe";
        return { url: u, fileName: name, size: 52_428_800, resumable: true, category: "programs" };
      }
      case "analyze_video":
        return {
          title: "Sample 4K Engineering Talk",
          thumbnail: TINY_PNG_DATA_URL,
          duration: 745,
          uploader: "WinDM Channel",
          site: "YouTube",
          qualities: [
            { id: "1080", label: "1080p", size: 185_000_000, note: "MP4 · 60 fps" },
            { id: "720", label: "720p", size: 95_000_000, note: "MP4 · 30 fps" },
            { id: "480", label: "480p", size: 48_000_000, note: "MP4 · 30 fps" },
          ],
          audios: [
            { id: "audio-best", label: "Best audio", size: 22_000_000, note: "MP3 · 245 kbps" },
          ],
          subtitles: ["en", "es"],
        };
      case "video_target":
        return { base: "Sample 4K Engineering Talk.mp4", renamed: "Sample 4K Engineering Talk (1).mp4", existing: null };
      case "analyze_playlist":
        return {
          title: "Rust Systems Playlist",
          thumbnail: TINY_PNG_DATA_URL,
          site: "YouTube",
          entries: [
            { url: "https://www.youtube.com/watch?v=1", title: "Part 1: Ownership", duration: 620, uploader: "RustConf", unavailable: false },
            { url: "https://www.youtube.com/watch?v=2", title: "Part 2: Async", duration: 840, uploader: "RustConf", unavailable: false },
          ],
        };
      case "spotify_read":
        return {
          kind: "track",
          name: "Midnight City",
          subtitle: "M83",
          album: "Hurry Up, We're Dreaming",
          trackNumber: 1,
          cover: TINY_PNG_DATA_URL,
          songs: [{ id: "s1", title: "Midnight City", artists: "M83", duration: 243 }],
          limited: false,
        };
      case "spotify_find":
        return { url: "https://music.youtube.com/watch?v=s1", title: args.title || "Track", duration: args.duration || 243, same: true, size: 7_400_000 };
      case "file_exists":
        return null;
      case "link_type":
        return String(args.url || "").includes("example.com") && !/\.[a-z0-9]{2,5}$/i.test(String(args.url))
          ? "text/html"
          : "application/octet-stream";
      case "resolve_link":
        return { url: args.url, fileName: "resolved-file.zip" };
      case "add_task": {
        const t = {
          id: `dl-${nextTaskId++}`,
          kind: "file",
          quality: null,
          thumbnail: null,
          source: null,
          stage: args.start ? "Downloading" : null,
          items: null,
          infoHash: null,
          uploaded: 0,
          upSpeed: 0,
          peers: null,
          seeds: null,
          peersSeen: null,
          url: args.url,
          fileName: args.fileName || "new-download.bin",
          path: `${args.directory || state.settings.downloadDir}\\${args.fileName || "new-download.bin"}`,
          category: "other",
          status: args.start ? "downloading" : "paused",
          downloaded: 0,
          total: 52_428_800,
          speed: args.start ? 1_024_000 : 0,
          error: null,
          connections: args.connections || 4,
          addedAt: Date.now(),
          completedAt: null,
          queue: args.queue || null,
          speedLimitKbps: 0,
          openWhenDone: false,
          revealWhenDone: false,
          shutdownWhenDone: false,
          clip: null,
          subs: null,
          format: null,
          checksum: null,
          post: null,
        };
        state.tasks = [t, ...state.tasks];
        emitEvent("tasks", structuredClone(state.tasks));
        return structuredClone(t);
      }
      case "add_media": {
        const t = {
          id: `dl-${nextTaskId++}`,
          kind: args.kind || "video",
          quality: args.quality || "1080",
          thumbnail: args.thumbnail || null,
          source: args.source || "YouTube",
          stage: args.start ? "Downloading" : null,
          items: null,
          infoHash: null,
          uploaded: 0,
          upSpeed: 0,
          peers: null,
          seeds: null,
          peersSeen: null,
          url: args.url,
          fileName: `${args.title || "Video"}.mp4`,
          path: `${args.directory || state.settings.downloadDir}\\${args.title || "Video"}.mp4`,
          category: "video",
          status: args.start ? "downloading" : "paused",
          downloaded: 0,
          total: 185_000_000,
          speed: args.start ? 2_500_000 : 0,
          error: null,
          connections: 1,
          addedAt: Date.now(),
          completedAt: null,
          queue: args.queue || null,
          speedLimitKbps: 0,
          openWhenDone: false,
          revealWhenDone: false,
          shutdownWhenDone: false,
          clip: null,
          subs: null,
          format: "mp4",
          checksum: null,
          post: null,
        };
        state.tasks = [t, ...state.tasks];
        emitEvent("tasks", structuredClone(state.tasks));
        return structuredClone(t);
      }
      case "add_torrent": {
        const t = {
          id: `tor-${nextTaskId++}`,
          kind: "torrent",
          quality: null,
          thumbnail: null,
          source: null,
          stage: args.start ? "Finding peers" : null,
          items: null,
          infoHash: "9988776655443322110099887766554433221100",
          uploaded: 0,
          upSpeed: 0,
          peers: 0,
          seeds: 0,
          peersSeen: 0,
          url: args.src,
          fileName: args.name || "Added-Torrent",
          path: `${args.directory || state.settings.downloadDir}\\${args.name || "Added-Torrent"}`,
          category: "programs",
          status: args.start ? "downloading" : "paused",
          downloaded: 0,
          total: 660_000_000,
          speed: 0,
          error: null,
          connections: 0,
          addedAt: Date.now(),
          completedAt: null,
          queue: null,
          speedLimitKbps: 0,
          openWhenDone: false,
          revealWhenDone: false,
          shutdownWhenDone: false,
          clip: null,
          subs: null,
          format: null,
          checksum: null,
          post: null,
        };
        state.tasks = [t, ...state.tasks];
        emitEvent("tasks", structuredClone(state.tasks));
        return structuredClone(t);
      }
      case "pause_task":
        state.tasks = state.tasks.map((t) => (t.id === args.id ? { ...t, status: "paused", speed: 0 } : t));
        emitEvent("tasks", structuredClone(state.tasks));
        return null;
      case "resume_task":
        state.tasks = state.tasks.map((t) => (t.id === args.id ? { ...t, status: "downloading", speed: 1_500_000 } : t));
        emitEvent("tasks", structuredClone(state.tasks));
        return null;
      case "remove_task":
        state.tasks = state.tasks.filter((t) => t.id !== args.id);
        emitEvent("tasks", structuredClone(state.tasks));
        return null;
      case "rename_task":
        state.tasks = state.tasks.map((t) => (t.id === args.id ? { ...t, fileName: args.name } : t));
        emitEvent("tasks", structuredClone(state.tasks));
        return null;
      case "pause_all":
        state.tasks = state.tasks.map((t) => (t.status === "downloading" || t.status === "queued" ? { ...t, status: "paused", speed: 0 } : t));
        emitEvent("tasks", structuredClone(state.tasks));
        return null;
      case "resume_all":
        state.tasks = state.tasks.map((t) => (t.status === "paused" || t.status === "failed" ? { ...t, status: "downloading", speed: 1_000_000 } : t));
        emitEvent("tasks", structuredClone(state.tasks));
        return null;
      case "set_task_options":
        state.tasks = state.tasks.map((t) => (t.id === args.id ? { ...t, ...args.options } : t));
        emitEvent("tasks", structuredClone(state.tasks));
        return null;
      case "set_task_url":
        state.tasks = state.tasks.map((t) => (t.id === args.id ? { ...t, url: args.url } : t));
        emitEvent("tasks", structuredClone(state.tasks));
        return null;
      case "proxy_login":
        return null;
      default:
        return null;
    }
  };
}

/**
 * Checks layout invariants at the current page state.
 */
async function assertLayout(page, failures, contextLabel, vpOrOpts, extraOpts = {}) {
  // SHOTS_DIR=folder saves a picture at every check, named after it (to look at a layout without a phone).
  if (process.env.SHOTS_DIR) {
    fs.mkdirSync(process.env.SHOTS_DIR, { recursive: true });
    const name = contextLabel.replace(/[^\w.-]+/g, "_").slice(0, 120);
    await page.screenshot({ path: path.join(process.env.SHOTS_DIR, `${name}.png`) }).catch(() => {});
  }
  const isMobile = typeof vpOrOpts === "boolean" ? vpOrOpts : !!vpOrOpts?.isMobile;
  const opts = typeof vpOrOpts === "object" && vpOrOpts !== null && "expectBottomNav" in vpOrOpts ? vpOrOpts : extraOpts;
  const expectBottomNav = opts.expectBottomNav ?? isMobile;
  const checkTouchTargets = opts.checkTouchTargets ?? isMobile;
  const report = await page.evaluate(
    ({ isMobile: mob, expectBottomNav: expNav, checkTouchTargets: checkTargets }) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const sw = document.documentElement.scrollWidth;
      const cw = document.documentElement.clientWidth;
      const problems = [];

      if (sw > cw) {
        problems.push(`Horizontal overflow: scrollWidth=${sw} > clientWidth=${cw}`);
      }

      const isVisible = (el) => {
        if (!el) return false;
        const st = getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      const bottomNav = document.querySelector('[data-testid="mobile-bottom-nav"]');
      const sidebar = document.querySelector('nav[aria-label="Sidebar"]');

      if (mob) {
        if (expNav && !isVisible(bottomNav)) {
          problems.push("Expected [data-testid='mobile-bottom-nav'] to be visible on mobile.");
        }
        if (sidebar && isVisible(sidebar)) {
          problems.push("The wide-layout sidebar <nav aria-label='Sidebar'> should be hidden on phones.");
        }
        for (const capLabel of ["Minimize", "Maximize", "Restore"]) {
          const capBtn = document.querySelector(`button[aria-label="${capLabel}"]`);
          if (capBtn && isVisible(capBtn)) {
            problems.push(`Desktop caption button "${capLabel}" is visible on mobile.`);
          }
        }
      } else {
        if (!isVisible(sidebar)) {
          problems.push("Expected the sidebar <nav aria-label='Sidebar'> to be visible in the wide layout.");
        }
        if (bottomNav && isVisible(bottomNav)) {
          problems.push("Phone bottom nav should be absent/hidden in the wide layout.");
        }
      }

      // Check dialogs / modals / panes are within viewport
      const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter(isVisible);
      for (const d of dialogs) {
        const r = d.getBoundingClientRect();
        if (r.left < -2 || r.top < -2 || r.right > vw + 2 || r.bottom > vh + 2) {
          problems.push(
            `Dialog/modal clipped outside viewport (${vw}x${vh}): box=[${Math.round(r.left)}, ${Math.round(r.top)}, ${Math.round(r.right)}, ${Math.round(r.bottom)}] label="${d.getAttribute("aria-label") || d.textContent?.slice(0, 30)}"`,
          );
        }
      }

      // Check whether an element is inside an intentionally scrollable container
      const inHorizontalScroller = (el) => {
        let cur = el.parentElement;
        while (cur && cur !== document.body) {
          const st = getComputedStyle(cur);
          if ((st.overflowX === "auto" || st.overflowX === "scroll") && cur.scrollWidth > cur.clientWidth + 2) {
            return true;
          }
          cur = cur.parentElement;
        }
        return false;
      };
      const inVerticalScroller = (el) => {
        let cur = el.parentElement;
        while (cur && cur !== document.body) {
          const st = getComputedStyle(cur);
          if ((st.overflowY === "auto" || st.overflowY === "scroll") && cur.scrollHeight > cur.clientHeight + 2) {
            return true;
          }
          cur = cur.parentElement;
        }
        return false;
      };

      const STEPPER_LABELS = new Set(["Increment value", "Decrement value", "Up", "Down"]);

      // Check interactive controls aren't clipped outside viewport and meet touch-target sizes on mobile
      const controls = [...document.querySelectorAll('button, [role="tab"], [role="radio"]')].filter(isVisible);
      for (const el of controls) {
        const st = getComputedStyle(el);
        if (st.pointerEvents === "none") continue;
        // Skip hidden SpeedPanel content when closed
        if (el.closest('[aria-label="Download speed"]') && st.clipPath && st.clipPath !== "none") continue;
        const r = el.getBoundingClientRect();
        const horizClipped = !inHorizontalScroller(el) && (r.left < -2 || r.right > vw + 2);
        const vertClipped = !inVerticalScroller(el) && (r.top < -2 || r.bottom > vh + 2);
        if (horizClipped || vertClipped) {
          const label = el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent?.trim().slice(0, 30) || el.tagName;
          problems.push(`Control "${label}" clipped outside viewport (${vw}x${vh}): [${Math.round(r.left)}, ${Math.round(r.top)}, ${Math.round(r.right)}, ${Math.round(r.bottom)}]`);
        }
        if (mob && checkTargets) {
          const aria = el.getAttribute("aria-label") || "";
          if (STEPPER_LABELS.has(aria)) continue;
          const role = el.getAttribute("role");
          const isToggle = role === "checkbox" || role === "switch" || el.dataset.slot === "checkbox" || el.dataset.slot === "switch";
          const hitEl = isToggle ? (el.closest("label") || el.parentElement || el) : el;
          const hr = hitEl.getBoundingClientRect();
          const isPrimaryControl =
            !!el.closest('[data-testid="mobile-bottom-nav"]') ||
            !!el.closest('[role="dialog"]') ||
            !!el.closest('[role="toolbar"]') ||
            !!el.closest('[data-testid="mobile-download-card"]') ||
            !!el.closest('[data-testid="mobile-torrent-card"]') ||
            !!el.closest("[data-errorlog-card]") ||
            !!el.closest("header") ||
            aria === "Close" ||
            aria === "Back";
          const isTinyInlineClear = aria === "Clear search";
          if (isPrimaryControl && !isTinyInlineClear && (hr.height < 39.5 || hr.width < 39.5)) {
            const label = aria || el.getAttribute("title") || el.textContent?.trim().slice(0, 30) || el.tagName;
            problems.push(`Mobile tap target "${label}" too small: ${Math.round(hr.width)}x${Math.round(hr.height)}px (< 40px)`);
          }
          if (el.closest('[data-testid="mobile-bottom-nav"]') && hr.height < 44) {
            const label = aria || el.textContent?.trim().slice(0, 30) || el.tagName;
            problems.push(`Bottom nav tab "${label}" height ${Math.round(hr.height)}px (< 44px)`);
          }
        }
      }

      return problems;
    },
    { isMobile, expectBottomNav, checkTouchTargets },
  );

  for (const p of report) {
    failures.push(`[${contextLabel}] ${p}`);
  }
}

async function clickIfVisible(locator) {
  if (await locator.count()) {
    const first = locator.first();
    if (await first.isVisible().catch(() => false)) {
      await first.click();
      return true;
    }
  }
  return false;
}

async function runViewportScenario(browser, vp) {
  const failures = [];
  const consoleErrors = [];
  const pageErrors = [];

  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    // A phone's screen is bigger than WinDM's page: its bars and the camera cut-out take a strip (device test 2026-12-28).
    screen: { width: vp.width + (vp.isMobile && vp.width > vp.height ? 92 : 0), height: vp.height + 60 },
    deviceScaleFactor: 1,
    hasTouch: vp.isMobile,
    isMobile: vp.isMobile,
    // Sizes are measured right after a window opens: without motion they are final (a scale-in showed 40 px as 39).
    reducedMotion: "reduce",
    // What the Android app's WebView calls itself on a phone and on a tablet.
    userAgent: vp.isMobile
      ? "Mozilla/5.0 (Linux; Android 13; SM-S918B Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36"
      : "Mozilla/5.0 (Linux; Android 14; SM-X710 Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Safari/537.36",
  });
  const page = await context.newPage();

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });

  const tinyPngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVQI12NgQAP///8PAA8AAf8B/w8DAAAAAElFTkSuQmCC",
    "base64",
  );
  await page.route("https://example.com/**", async (route) => {
    const url = route.request().url();
    if (url.endsWith(".png")) {
      return route.fulfill({ status: 200, contentType: "image/png", body: tinyPngBytes });
    }
    if (url.endsWith(".pdf")) {
      return route.fulfill({ status: 200, contentType: "application/pdf", body: Buffer.from("%PDF-1.4\n%%EOF\n") });
    }
    return route.fulfill({ status: 200, contentType: "application/octet-stream", body: Buffer.alloc(0) });
  });
  await page.route("**/favicon.ico", (route) => route.fulfill({ status: 204, body: "" }));

  await page.addInitScript(installTauriMock, { platform: vp.platform });
  // The first-time tour would cover every screen: marked as seen; its own step below shows it on purpose.
  await page.addInitScript(() => {
    try {
      localStorage.setItem("windm-tour-done", "1");
    } catch {}
  });
  await page.goto(PREVIEW_URL, { waitUntil: "domcontentloaded" });

  // Wait for app state to mount (Downloader content visible)
  await page.getByText("ubuntu-24.04.1-desktop-amd64.iso").first().waitFor({ state: "visible", timeout: 10000 });
  await page.waitForTimeout(250);

  const closeActiveDialog = async () => {
    const dlg = page.locator('[role="dialog"]').last();
    if (await dlg.count()) {
      const closeBtn = dlg.getByRole("button", { name: "Close" }).first();
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click();
        await page.waitForTimeout(150);
        return;
      }
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  };

  // 1. Downloader main view
  await assertLayout(page, failures, `${vp.name} / Downloader`, vp);

  // The first-time tour (tour.tsx): six cards, each on screen, Next through to Done, then gone.
  await page.evaluate(() => window.dispatchEvent(new Event("windm-tour")));
  await page.waitForTimeout(400);
  for (let n = 1; n <= 6; n++) {
    const card = page.locator('[aria-labelledby="windm-tour-title"]');
    if (!(await card.isVisible().catch(() => false))) {
      failures.push(`[${vp.name} / Tour] Step ${n} isn't showing.`);
      break;
    }
    await assertLayout(page, failures, `${vp.name} / Tour step ${n}`, { isMobile: vp.isMobile, expectBottomNav: vp.isMobile });
    const box = await page.locator("#windm-tour-title").evaluate((el) => el.closest("div").getBoundingClientRect().toJSON());
    if (box.left < 0 || box.top < 0 || box.right > vp.width || box.bottom > vp.height) {
      failures.push(`[${vp.name} / Tour] Step ${n}'s card is off screen: ${JSON.stringify(box)}`);
    }
    await page.getByRole("button", { name: n === 1 ? "Start" : n === 6 ? "Done" : "Next", exact: true }).click();
    await page.waitForTimeout(500); // the old card fades out and the new one in (0.16 s each)
  }
  if (await page.locator('[aria-labelledby="windm-tour-title"]').isVisible().catch(() => false)) {
    failures.push(`[${vp.name} / Tour] Still showing after Done.`);
  }

  if (vp.isMobile) {
    // Check mobile download cards & explicit-only Details sheet
    const dlCards = page.locator('[data-testid="mobile-download-card"]');
    if ((await dlCards.count()) === 0) {
      failures.push(`[${vp.name} / Downloader] Expected [data-testid="mobile-download-card"] elements to render on mobile.`);
    } else {
      // Ensure Details sheet is NOT auto-opened on mount
      if ((await page.locator('[role="dialog"]').count()) > 0) {
        failures.push(`[${vp.name} / Downloader] Details sheet auto-opened on mount; should open only on explicit tap.`);
      }
      // A running download's card opens its Download window (owner, 2026-12-11).
      await dlCards.first().getByText("ubuntu-24.04.1-desktop-amd64.iso").click();
      await page.waitForTimeout(250);
      await assertLayout(page, failures, `${vp.name} / MobileWindowHost DownloadWindow`, { isMobile: true, expectBottomNav: false });
      if (!(await page.getByRole("button", { name: "Stop" }).last().isVisible().catch(() => false))) {
        failures.push(`[${vp.name} / Downloader] Tapping a running download should open its Download window (with Stop).`);
      }
      const dlWin = page.locator('[role="dialog"]').last();
      if (await clickIfVisible(dlWin.getByRole("button", { name: /Speed/i }))) {
        await page.waitForTimeout(150);
        await assertLayout(page, failures, `${vp.name} / DownloadWindow Speed popover`, { isMobile: true, expectBottomNav: false });
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      }
      // Its own ✕ (the Speed pop-up may still be fading out as the "last" dialog).
      await dlWin.getByRole("button", { name: "Close", exact: true }).first().click().catch(() => closeActiveDialog());
      await page.waitForTimeout(250);
      // A finished download's card opens Download details, with Open and Show in folder on one row.
      await dlCards.getByText("design-system-assets-v2.zip").first().click();
      await page.waitForTimeout(250);
      await assertLayout(page, failures, `${vp.name} / Downloader Details sheet`, { isMobile: true, expectBottomNav: false });
      const openBox = await page.getByRole("button", { name: "Open", exact: true }).last().boundingBox().catch(() => null);
      const folderBox = await page.getByRole("button", { name: "Show in folder" }).last().boundingBox().catch(() => null);
      if (!openBox || !folderBox) {
        failures.push(`[${vp.name} / Downloader] Download details of a finished download should have Open and Show in folder.`);
      } else if (Math.abs(openBox.y - folderBox.y) > 2) {
        failures.push(`[${vp.name} / Downloader] Open and Show in folder should sit on one row.`);
      }
      await closeActiveDialog();
      await page.waitForTimeout(250);
      // A finished video with a long title: its name cut after 3 words, Save to without the name (owner, 2026-12-25).
      await dlCards.getByText(/He gets a big surprise/).first().click();
      await page.waitForTimeout(250);
      const sheet = page.locator('[role="dialog"]').last();
      const sheetText = (await sheet.innerText().catch(() => "")) || "";
      if (!sheetText.includes("He gets a…") || !sheetText.includes("Download/WinDM/Downloader/Video")) {
        failures.push(`[${vp.name} / Downloader] A finished video's details should show "He gets a…" and its folder.`);
      }
      if (sheetText.includes("at what cost")) {
        failures.push(`[${vp.name} / Downloader] A finished video's details should not show its whole name (Save to included).`);
      }
      await closeActiveDialog();
      // Close the underlying Details sheet if still open. Up to three layers can be open here (a popover, the
      // download window, the Details sheet) and an Escape can be spent on a popover, so allow a few more tries.
      for (let guard = 0; guard < 6 && (await page.locator('[role="dialog"]').count()) > 0; guard++) {
        await closeActiveDialog();
      }
    }

    // Test MobileWindowHost AddWindow (+ Add)
    if (await clickIfVisible(page.getByRole("button", { name: "Add download" }))) {
      // The window slides in (its 3D entrance ignores reduced motion): measure once it has stopped moving.
      await page.waitForFunction(
        () =>
          new Promise((resolve) => {
            const el = [...document.querySelectorAll('[role="dialog"]')].pop();
            if (!el) return resolve(false);
            const a = el.getBoundingClientRect().top;
            setTimeout(() => resolve(Math.abs(el.getBoundingClientRect().top - a) < 0.5), 150);
          }),
        null,
        { timeout: 3000 },
      ).catch(() => {});
      await assertLayout(page, failures, `${vp.name} / MobileWindowHost AddWindow`, { isMobile: true, expectBottomNav: false });
      await clickIfVisible(page.locator('[role="dialog"]').last().getByRole("button", { name: "Cancel" }));
      await page.waitForTimeout(150);
    }
  } else {
    // Desktop: check InfoPanel by clicking first row
    await page.getByText("ubuntu-24.04.1-desktop-amd64.iso").first().click();
    await page.waitForTimeout(200);
    await assertLayout(page, failures, `${vp.name} / Downloader InfoPanel`, vp);
  }

  // 2. SpeedPanel check
  if (vp.isMobile) {
    const speedToggle = page.locator('[aria-label="Toggle speed panel"]').first();
    if (await speedToggle.isVisible().catch(() => false)) {
      await speedToggle.click();
      await page.waitForTimeout(250);
      await assertLayout(page, failures, `${vp.name} / SpeedPanel open`, vp);
      await clickIfVisible(page.locator('[aria-label="Close speed panel"]').or(speedToggle));
      await page.waitForTimeout(150);
    }
  } else {
    const speedSlot = page.locator('[aria-label="Download speed"]').locator("..").first();
    if (await speedSlot.isVisible().catch(() => false)) {
      await speedSlot.hover();
      await page.waitForTimeout(300);
      await assertLayout(page, failures, `${vp.name} / SpeedPanel hover`, vp);
      await page.mouse.move(10, 10);
      await page.waitForTimeout(250);
    }
  }

  // 3. SearchBox check
  if (vp.isMobile) {
    const searchToggle = page.getByRole("button", { name: "Search", exact: true }).first();
    if (await searchToggle.isVisible().catch(() => false)) {
      await searchToggle.click();
      await page.waitForTimeout(150);
      const searchInput = page.locator('input[role="combobox"], input[placeholder^="Search"]').first();
      if (await searchInput.isVisible().catch(() => false)) {
        await searchInput.fill("ubuntu");
        await page.waitForTimeout(200);
        await assertLayout(page, failures, `${vp.name} / SearchBox dropdown`, vp);
        await clickIfVisible(page.getByRole("button", { name: "Close search", exact: true }));
        await page.waitForTimeout(150);
      }
    }
  } else {
    const searchInput = page.locator('input[role="combobox"], input[placeholder^="Search"]').first();
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.click();
      await searchInput.fill("ubuntu");
      await page.waitForTimeout(200);
      await assertLayout(page, failures, `${vp.name} / SearchBox dropdown`, vp);
      await searchInput.fill("");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(150);
    }
  }

  // 4. Switch to Torrents
  if (vp.isMobile) {
    await page.locator('[data-testid="mobile-bottom-nav"]').getByRole("button", { name: /Torrents/i }).click();
  } else {
    await page.locator('nav[aria-label="Sidebar"]').getByText("Torrents", { exact: true }).click();
  }
  await page.getByText("Fedora-Workstation-Live-x86_64-41").first().waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(200);
  await assertLayout(page, failures, `${vp.name} / Torrents`, vp);

  // Open Add torrent dialog via magnet link input
  if (vp.isMobile) {
    await clickIfVisible(page.getByRole("button", { name: /magnet|Paste/i }).first());
    await page.waitForTimeout(100);
  }
  const magnetInput = page.locator('input[placeholder*="magnet"]').first();
  if (await magnetInput.isVisible().catch(() => false)) {
    await magnetInput.fill("magnet:?xt=urn:btih:9988776655443322110099887766554433221100&dn=Debian");
    await magnetInput.press("Enter");
    await page.getByText("Debian-12.8-netinst-amd64").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(200);
    await assertLayout(page, failures, `${vp.name} / Add torrent dialog`, { isMobile: vp.isMobile, expectBottomNav: false });
    await clickIfVisible(page.locator('[role="dialog"]').last().getByRole("button", { name: "Cancel" }));
    await page.waitForTimeout(150);
  }

  if (vp.isMobile) {
    const torCards = page.locator('[data-testid="mobile-torrent-card"]');
    if ((await torCards.count()) === 0) {
      failures.push(`[${vp.name} / Torrents] Expected [data-testid="mobile-torrent-card"] elements.`);
    } else {
      await torCards.first().getByText("Fedora-Workstation-Live-x86_64-41").click();
      await page.waitForTimeout(250);
      await assertLayout(page, failures, `${vp.name} / Torrents Details sheet`, { isMobile: true, expectBottomNav: false });
      const dlg = page.locator('[role="dialog"]').last();
      for (const tabName of ["Trackers", "Peers", "Content", "Speed", "General"]) {
        if (await clickIfVisible(dlg.getByRole("tab", { name: tabName }).or(dlg.getByRole("radio", { name: tabName })))) {
          await page.waitForTimeout(150);
          await assertLayout(page, failures, `${vp.name} / Torrents Details (${tabName})`, { isMobile: true, expectBottomNav: false });
        }
      }
      await closeActiveDialog();
    }
  } else {
    await page.getByText("Fedora-Workstation-Live-x86_64-41").first().click();
    await page.waitForTimeout(200);
    for (const tabName of ["Trackers", "Peers", "Content", "Speed", "General"]) {
      if (await clickIfVisible(page.getByRole("radio", { name: tabName }).or(page.getByRole("tab", { name: tabName })))) {
        await page.waitForTimeout(150);
        await assertLayout(page, failures, `${vp.name} / Torrents Panel (${tabName})`, vp);
      }
    }
  }

  // 5. Switch to Site Grabber
  if (vp.isMobile) {
    await page.locator('[data-testid="mobile-bottom-nav"]').getByRole("button", { name: /Grabber/i }).click();
  } else {
    await page.locator('nav[aria-label="Sidebar"]').getByText("Site grabber", { exact: true }).click();
  }
  await page.waitForTimeout(250);
  await assertLayout(page, failures, `${vp.name} / Site grabber empty`, vp);

  // Grab a page and inspect results + PreviewDialog + SVGs + Editor + GIFs + Saved site
  const grabInput = page.locator('input[placeholder="Paste a page link"]').first();
  if (await grabInput.isVisible().catch(() => false)) {
    await grabInput.fill("https://example.com");
    await page.getByRole("button", { name: "Grab" }).first().click();
    await page.getByText("handbook.pdf").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(250);
    await assertLayout(page, failures, `${vp.name} / Site grabber results`, vp);

    // PreviewDialog from grabbed links
    if (await clickIfVisible(page.getByRole("button", { name: "Preview" }).first())) {
      await page.waitForTimeout(200);
      await assertLayout(page, failures, `${vp.name} / PreviewDialog`, { isMobile: vp.isMobile, expectBottomNav: false });
      await closeActiveDialog();
    }

    // Open Grab SVGs -> Editor
    if (await clickIfVisible(page.getByRole("button", { name: "Grab SVGs" }))) {
      await page.getByText("logo.svg").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(250);
      await assertLayout(page, failures, `${vp.name} / SVGs gallery`, vp);
      if (await clickIfVisible(page.locator('[aria-label="Edit logo.svg"]'))) {
        await page.waitForTimeout(250);
        await assertLayout(page, failures, `${vp.name} / SVG Editor`, { isMobile: vp.isMobile, expectBottomNav: false });
        await closeActiveDialog();
      }
    }
  }

  // Saved sites
  if (vp.isMobile) {
    if (await clickIfVisible(page.getByRole("button", { name: /Saved sites/i }))) {
      await page.waitForTimeout(200);
      await assertLayout(page, failures, `${vp.name} / Saved sites picker`, { isMobile: true, expectBottomNav: false });
      if (await clickIfVisible(page.locator('[role="dialog"]').last().getByText("example.com").first())) {
        await page.waitForTimeout(250);
        await assertLayout(page, failures, `${vp.name} / Saved site view`, vp);
      }
    }
  } else {
    await page.locator('nav[aria-label="Sidebar"]').getByText("example.com", { exact: true }).click();
    await page.waitForTimeout(250);
    await assertLayout(page, failures, `${vp.name} / Saved site view`, vp);
  }

  // 6. Error Log
  if (vp.isMobile) {
    await page.locator('[data-testid="mobile-bottom-nav"]').getByRole("button", { name: /More/i }).click();
    await page.waitForTimeout(200);
    await assertLayout(page, failures, `${vp.name} / More sheet`, { isMobile: true, expectBottomNav: false });
    await page.getByText("Error log", { exact: true }).first().click();
  } else {
    await page.locator('nav[aria-label="Sidebar"]').getByText("Error log", { exact: true }).click();
  }
  await page.waitForTimeout(250);
  await assertLayout(page, failures, `${vp.name} / Error log (Open)`, vp);
  for (const t of [/Solved/i, /Activity/i, /Open/i]) {
    if (await clickIfVisible(page.getByRole("radio", { name: t }).or(page.getByRole("tab", { name: t })))) {
      await page.waitForTimeout(150);
      await assertLayout(page, failures, `${vp.name} / Error log (${t.source})`, vp);
    }
  }


  if (vp.isMobile) {
    await page.locator('[data-testid="mobile-bottom-nav"]').getByRole("button", { name: /More/i }).click();
    await page.waitForTimeout(200);
    await page.getByText("Settings", { exact: true }).first().click();
  } else {
    await page.locator('nav[aria-label="Sidebar"]').getByText("Settings", { exact: true }).click();
  }
  await page.waitForTimeout(250);
  const setDlg = page.locator('[role="dialog"]').last();
  await assertLayout(page, failures, `${vp.name} / Settings (General)`, { isMobile: vp.isMobile, expectBottomNav: false });

  for (const sPage of ["Speed", "Torrents", "Appearance", "Notifications", "About"]) {
    if (vp.isMobile) {
      await clickIfVisible(setDlg.getByRole("button", { name: /Show pages/i }));
      await page.waitForTimeout(150);
    }
    if (await clickIfVisible(setDlg.getByText(sPage, { exact: true }).first())) {
      await page.waitForTimeout(200);
      await assertLayout(page, failures, `${vp.name} / Settings (${sPage})`, { isMobile: vp.isMobile, expectBottomNav: false });
    }
  }
  if (vp.isMobile) {
    // Back goes one step at a time through the pages visited (and the ☰ list first), and closes Settings only after
    // the first page (owner, 2026-12-27: Back closed all of Settings).
    const back = () => page.evaluate(() => window.__windmHandleBack?.());
    const shown = () => page.evaluate(() => (document.querySelector('[role="dialog"]')?.innerText || "").replace(/\s+/g, " ").slice(0, 40));
    const pagesSeen = new Set([await shown()]);
    let backs = 0;
    while ((await page.locator('[role="dialog"]').count()) > 0 && backs < 10) {
      await back();
      backs++;
      await page.waitForTimeout(250);
      if ((await page.locator('[role="dialog"]').count()) > 0) pagesSeen.add(await shown());
    }
    if (backs < 4 || pagesSeen.size < 4) failures.push(`[${vp.name} / Settings] Back should step back through the pages visited before closing Settings (closed after ${backs} Back, ${pagesSeen.size} pages).`);
    if ((await page.locator('[role="dialog"]').count()) > 0) failures.push(`[${vp.name} / Settings] Back on the first page should close Settings.`);
    // A finger's swipe reaches the last download, whatever the page's height (owner, 2026-12-29: with bigger text the
    // fixed toolbar and filters left the list no room). At the end of the scroll the last card is whole on screen.
    const listReachable = async (when) => {
      const r = await page.evaluate(() => {
        const list = document.querySelector('[role="list"][aria-label="Downloads"]');
        const nav = document.querySelector('[data-testid="mobile-bottom-nav"]').getBoundingClientRect();
        let box = list;
        while (box && !(["auto", "scroll"].includes(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1)) box = box.parentElement;
        const cards = [...list.children];
        const last = cards[cards.length - 1];
        if (box) box.scrollTop = box.scrollHeight;
        const b = last.getBoundingClientRect();
        const area = (box ?? list).getBoundingClientRect();
        const seen = Math.min(b.bottom, area.bottom, nav.top) - Math.max(b.top, area.top);
        if (box) box.scrollTop = 0;
        return { room: Math.round(area.height), card: Math.round(b.height), seen: Math.round(seen) };
      });
      if (r.seen < Math.min(r.card, r.room) - 2 || r.room < 120) failures.push(`[${vp.name} / Downloads] The list should scroll to its last download (${when}): ${JSON.stringify(r)}.`);
    };
    await page.locator('[data-testid="mobile-bottom-nav"]').getByRole("button", { name: /Downloads/i }).click();
    await page.waitForTimeout(250);
    await listReachable("normal text");
    // The bottom tabs' names are whole and all five tabs on screen at every width bigger text gives, with narrow and
    // wide fonts (phones and computers differ; CI's cut "Downloads" at 342 px, 2026-12-28).
    if (vp.height > vp.width) {
      for (const font of ["", "Roboto", "Liberation Sans", "DejaVu Sans"]) {
        const style = await page.addStyleTag({ content: font ? `[data-testid="mobile-bottom-nav"] * { font-family: "${font}" !important }` : "/* the app's font */" });
        for (const width of [288, 321, 342, 384]) {
          await page.setViewportSize({ width, height: vp.height });
          await page.waitForTimeout(60);
          const bad = await page.evaluate(() =>
            [...document.querySelectorAll('[data-testid="mobile-bottom-nav"] button')]
              .filter((b) => {
                const words = document.createRange();
                words.selectNodeContents(b.lastElementChild);
                const [name, label, tab] = [words, b.lastElementChild, b].map((x) => x.getBoundingClientRect());
                // Clipped by its own box, wider than its tab, or a tab off the screen.
                const clipped = getComputedStyle(b.lastElementChild).overflowX !== "visible" && name.width > label.width + 0.5;
                return clipped || name.width > tab.width + 0.5 || tab.right > innerWidth + 0.5;
              })
              .map((b) => b.lastElementChild.textContent),
          );
          if (bad.length) failures.push(`[${vp.name} / Bottom bar] Cut at ${width} px with ${font || "the app's font"}: ${bad.join(", ")}.`);
        }
        await style.evaluate((e) => e.remove());
      }
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
    }
    // Appearance: Dark, Light, Custom only; no Frosted pop-ups or Animated icons; Size zooms; Custom's colors pick.
    await page.locator('[data-testid="mobile-bottom-nav"]').getByRole("button", { name: /More/i }).click();
    await page.waitForTimeout(200);
    await page.getByText("Settings", { exact: true }).first().click();
    await page.waitForTimeout(250);
    const dlg = page.locator('[role="dialog"]').last();
    await clickIfVisible(dlg.getByRole("button", { name: /Show pages/i }));
    await page.waitForTimeout(150);
    // The page list: finger-sized rows and readable words (owner, 2026-12-29).
    const item = await dlg.locator(".fui-NavItem").first().evaluate((e) => [e.getBoundingClientRect().height, parseFloat(getComputedStyle(e).fontSize), e.querySelector("svg").getBoundingClientRect().width]);
    if (item[0] < 44 || item[1] < 15 || item[2] < 19) failures.push(`[${vp.name} / Settings] The page list looks too small: row ${item[0]}, text ${item[1]}, icon ${item[2]} px.`);
    await assertLayout(page, failures, `${vp.name} / Settings page list`, { isMobile: true, expectBottomNav: false });
    await dlg.getByText("Appearance", { exact: true }).first().click();
    await page.waitForTimeout(250);
    const text = await dlg.innerText();
    if (/Frosted|Animated icons/.test(text)) failures.push(`[${vp.name} / Appearance] Frosted pop-ups and Animated icons should be gone.`);
    const combos = dlg.getByRole("combobox");
    // Drop-downs appear at once: whole within four frames, nothing longer than 20 ms still moving (owner, 2026-12-28).
    await combos.first().click();
    const popup = await page.evaluate(async () => {
      for (let i = 0; i < 4; i++) await new Promise((done) => requestAnimationFrame(done));
      const el = document.querySelector('[data-slot="select-content"]');
      if (!el) return { missing: true };
      const st = getComputedStyle(el);
      const moving = el
        .getAnimations({ subtree: true })
        .filter((x) => x.playState === "running" && Number(x.effect?.getComputedTiming().duration) > 20)
        .map((x) => `${x.effect?.target?.getAttribute?.("data-slot") || x.effect?.target?.tagName} ${x.effect?.getComputedTiming().duration} ms`);
      return { opacity: st.opacity, transform: st.transform, moving };
    });
    if (popup.missing || popup.opacity !== "1" || !["none", "matrix(1, 0, 0, 1, 0, 0)"].includes(popup.transform) || popup.moving.length > 0) {
      failures.push(`[${vp.name} / Appearance] A drop-down should appear at once, without an animation: ${JSON.stringify(popup)}.`);
    }
    await page.waitForTimeout(200);
    const options = (await page.getByRole("option").allInnerTexts()).map((t) => t.trim());
    if (options.join(",") !== "Dark,Light,Custom") failures.push(`[${vp.name} / Appearance] Theme should offer Dark, Light, Custom; got ${options.join(", ")}.`);
    await page.getByRole("option", { name: "Custom" }).click();
    await page.waitForTimeout(250);
    await dlg.getByRole("button", { name: "Choose accent color" }).click();
    await page.waitForTimeout(250);
    const chip = page.getByRole("option", { name: "#EF4444" });
    if (!(await chip.isVisible().catch(() => false))) failures.push(`[${vp.name} / Appearance] Custom's accent should open WinDM's color grid on a phone.`);
    else {
      await assertLayout(page, failures, `${vp.name} / Appearance color grid`, { isMobile: true, expectBottomNav: false });
      await chip.click();
      await page.waitForTimeout(250);
      const hex = await dlg.getByRole("textbox", { name: "Accent color color (hex)" }).inputValue().catch(() => "");
      if (hex !== "#EF4444") failures.push(`[${vp.name} / Appearance] Picking a color should set it (hex shows ${hex}).`);
    }
    // A finger's taps: open, closed, open, closed. The tap that closes a drop-down must not open it again (owner,
    // 2026-12-28). By position: an open list hides the page behind it from role look-ups.
    const taps = async (what, target, list) => {
      const b = await target.boundingBox();
      const seen = [];
      for (let i = 0; i < 4; i++) {
        await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
        await page.waitForTimeout(250);
        seen.push(await page.locator(list).filter({ visible: true }).count());
      }
      if (seen.join() !== "1,0,1,0") {
        failures.push(`[${vp.name} / touch] ${what}: taps should open, close, open, close (1,0,1,0); got ${seen.join()}.`);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
      }
    };
    await taps("Theme drop-down", combos.first(), '[data-slot="select-content"]');
    await taps("Accent color grid", dlg.getByRole("button", { name: "Choose accent color" }), '[role="listbox"][aria-label="Accent color"]');
    await combos.first().click();
    await page.waitForTimeout(200);
    await page.getByRole("option", { name: "Dark" }).click();
    await page.waitForTimeout(200);
    // Size: Large lays the page out narrower and shows it bigger (the viewport), Normal puts it back.
    const sizeBox = dlg.getByRole("combobox").last();
    await sizeBox.click();
    await page.waitForTimeout(200);
    await page.getByRole("option", { name: "Large", exact: true }).click();
    await page.waitForTimeout(300);
    const meta = await page.evaluate(() => document.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? "");
    if (!meta.includes("initial-scale=1.12")) failures.push(`[${vp.name} / Appearance] Size Large should zoom the page (viewport: ${meta}).`);
    // The zoomed page is as wide and as tall as the screen shows, also after turning the phone and back.
    const fits = async (when) => {
      const v = await page.evaluate(() => {
        const r = document.documentElement;
        const cut = [...document.querySelectorAll('[role="dialog"] button[aria-label="Close"], [data-testid="mobile-bottom-nav"] button')]
          .map((e) => e.getBoundingClientRect())
          .filter((b) => b.width && (b.right > visualViewport.width + 2 || b.bottom > visualViewport.height + 2)).length;
        const names = [...document.querySelectorAll('[data-testid="mobile-bottom-nav"] button > span:last-child')].filter((e) => e.getBoundingClientRect().width > e.parentElement.getBoundingClientRect().width + 0.5 || e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent);
        return { names, page: [r.clientWidth, r.clientHeight], shown: [visualViewport.width, visualViewport.height], scale: visualViewport.scale, cut };
      });
      if (Math.abs(v.page[0] - v.shown[0]) > 1.5 || Math.abs(v.page[1] - v.shown[1]) > 2 || v.cut > 0 || v.names.length > 0) failures.push(`[${vp.name} / Appearance] Bigger text runs off the screen (${when}): ${JSON.stringify(v)}.`);
      return v.scale;
    };
    await fits("Large");
    await sizeBox.click();
    await page.waitForTimeout(200);
    await page.getByRole("option", { name: "Larger", exact: true }).click();
    await page.waitForTimeout(300);
    const scale = await fits("Larger");
    if (Math.abs(scale - 1.25) > 0.01) failures.push(`[${vp.name} / Appearance] Size Larger should show the page 1.25 times bigger, not ${scale}.`);
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await page.waitForTimeout(400);
    await fits("Larger, turned");
    if (vp.height > vp.width) await listReachable("Larger, lying down");
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(400);
    await fits("Larger, turned back");
    await sizeBox.click();
    await page.waitForTimeout(200);
    await page.getByRole("option", { name: "Normal", exact: true }).click();
    await page.waitForTimeout(300);
    // Advanced: no Backup, no Other apps; Proxy's drop-down beside its title, also with an own proxy (owner, 2026-12-28).
    await clickIfVisible(dlg.getByRole("button", { name: /Show pages/i }));
    await page.waitForTimeout(150);
    await dlg.getByText("Advanced", { exact: true }).first().click();
    await page.waitForTimeout(250);
    const adv = await dlg.innerText();
    if (/Backup|Export settings|Import settings|Other apps|Let other apps/.test(adv)) failures.push(`[${vp.name} / Advanced] Backup and Other apps should be gone.`);
    if (!adv.includes("Reset all settings")) failures.push(`[${vp.name} / Advanced] Reset all settings should still be there.`);
    const proxyRow = dlg.locator('[data-setting="proxy"]');
    const besideTitle = async (when) => {
      const title = await proxyRow.getByText("Proxy", { exact: true }).boundingBox();
      const box = await proxyRow.getByRole("combobox").boundingBox();
      if (!title || !box || box.y > title.y + title.height || box.x < title.x + title.width) {
        failures.push(`[${vp.name} / Advanced] Proxy's drop-down should be next to its title (${when}): ${JSON.stringify({ title, box })}.`);
      }
    };
    await besideTitle("system");
    const cut = await proxyRow.getByRole("combobox").evaluate((el) => [...el.querySelectorAll('[data-slot="select-value"], [data-slot="select-value"] *')].some((x) => x.scrollWidth > x.clientWidth + 1 && x.clientWidth > 0));
    if (cut) failures.push(`[${vp.name} / Advanced] Proxy's drop-down should show its whole choice.`);
    await assertLayout(page, failures, `${vp.name} / Settings (Advanced)`, { isMobile: true, expectBottomNav: false });
    await proxyRow.getByRole("combobox").click();
    await page.waitForTimeout(150);
    await page.getByRole("option", { name: "My own proxy" }).click();
    await page.waitForTimeout(250);
    await besideTitle("own proxy");
    if (!(await dlg.locator('[data-setting="proxyUrl"] input').isVisible().catch(() => false))) failures.push(`[${vp.name} / Advanced] An own proxy should show its address field.`);
    await assertLayout(page, failures, `${vp.name} / Settings (Advanced own proxy)`, { isMobile: true, expectBottomNav: false });
    await proxyRow.getByRole("combobox").click();
    await page.waitForTimeout(150);
    await page.getByRole("option", { name: /system setting/i }).click();
    await page.waitForTimeout(200);
  }
  await closeActiveDialog();
  if (vp.isMobile) {
    // Light theme: the status chips (Downloads, Torrents) have no box around them, the type switcher keeps its line
    // (owner, 2026-12-28). The theme's rule hangs on the root's `dark` class.
    await page.waitForTimeout(300);
    const nav = page.locator('[data-testid="mobile-bottom-nav"]');
    const shadow = (label) =>
      page.evaluate((l) => {
        const el = document.querySelector(`[role="tablist"][aria-label="${l}"]`);
        if (!el) return "missing";
        const root = document.documentElement;
        const dark = root.classList.contains("dark");
        root.classList.remove("dark");
        const v = getComputedStyle(el).boxShadow;
        root.classList.toggle("dark", dark);
        return v;
      }, label);
    await nav.getByRole("button", { name: /Downloads/i }).click();
    await page.waitForTimeout(300);
    const chips = await shadow("Download filters");
    const types = await shadow("File types");
    await nav.getByRole("button", { name: /Torrents/i }).click();
    await page.waitForTimeout(300);
    const torrentChips = await shadow("Torrent filters");
    if (chips !== "none" || torrentChips !== "none") failures.push(`[${vp.name} / light] The status chips should have no box around them (Downloads: ${chips}, Torrents: ${torrentChips}).`);
    if (types === "none" || types === "missing") failures.push(`[${vp.name} / light] The type switcher should keep its line (${types}).`);
  }

  for (const err of consoleErrors) {
    failures.push(`[${vp.name}] Console error: ${err}`);
  }
  for (const err of pageErrors) {
    failures.push(`[${vp.name}] Uncaught pageerror: ${err}`);
  }

  await context.close();
  return failures;
}

async function main() {
  const args = process.argv.slice(2);
  const wideOnly = args.includes("--wide-only");
  const vpFlag = args.find((a) => a.startsWith("--viewport="))?.split("=")[1];

  const targets = wideOnly
    ? VIEWPORTS.filter((v) => !v.isMobile)
    : vpFlag
      ? VIEWPORTS.filter((v) => v.name === vpFlag)
      : VIEWPORTS;

  if (targets.length === 0) {
    console.error(`No matching viewport found for args: ${args.join(" ")}`);
    process.exit(1);
  }

  const executablePath = findBrowserExecutable();
  const server = startPreviewServer();

  const cleanup = async () => {
    await server.stop();
  };
  process.on("SIGINT", async () => {
    await cleanup();
    process.exit(130);
  });
  process.on("SIGTERM", async () => {
    await cleanup();
    process.exit(143);
  });

  let browser;
  const allFailures = [];
  try {
    await waitForServer(PREVIEW_URL);
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ["--disable-gpu", "--no-sandbox"],
    });

    for (const vp of targets) {
      console.log(`\n▶ Running viewport ${vp.name} (${vp.width}×${vp.height}, platform=${vp.platform})...`);
      const failures = await runViewportScenario(browser, vp);
      if (failures.length === 0) {
        console.log(`  ✓ ${vp.name} passed all checks.`);
      } else {
        console.log(`  ✗ ${vp.name} had ${failures.length} failure(s):`);
        for (const f of failures) console.log(`    - ${f}`);
        allFailures.push(...failures);
      }
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    await cleanup();
  }

  if (allFailures.length > 0) {
    console.error(`\nFAILED: ${allFailures.length} responsive verification check(s) failed.`);
    process.exit(1);
  }
  console.log(`\nPASSED: All ${targets.length} viewport(s) passed responsive verification.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
