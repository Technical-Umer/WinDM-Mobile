import { useEffect, useState } from "react";
import { makeStyles, mergeClasses } from "@fluentui/react-components";
import { api } from "./api";
import { I } from "./icons";
import { c } from "./theme";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Field } from "./ui/Field";
import { Spinner } from "./ui/Spinner";

/** Where browsing starts and how far Up goes: without "All files access" WinDM can only save inside Download. */
const DEFAULT_ANDROID_ROOT = "/storage/emulated/0/Download";
const STORAGE_ROOT = "/storage/emulated/0";

const QUICK_PATHS = [
  { label: "WinDM", path: "/storage/emulated/0/Download/WinDM" },
  { label: "Download", path: "/storage/emulated/0/Download" },
];

type PickerRequest = {
  initial: string;
  resolve: (path: string | null) => void;
};

let androidEnabled = false;
let activeListener: ((req: PickerRequest | null) => void) | null = null;
let pendingResolve: ((path: string | null) => void) | null = null;

export function setFolderPickerAndroid(enabled: boolean) {
  androidEnabled = enabled;
}

export function isFolderPickerAndroid(): boolean {
  return androidEnabled;
}

export function requestAndroidFolder(initialPath: string): Promise<string | null> {
  if (pendingResolve) {
    pendingResolve(null);
    pendingResolve = null;
  }
  return new Promise((resolve) => {
    pendingResolve = resolve;
    if (activeListener) {
      activeListener({ initial: initialPath, resolve });
    } else {
      pendingResolve = null;
      resolve(null);
    }
  });
}

function normalizeAndroidPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /^[a-zA-Z]:[\\/]/.test(trimmed)) return DEFAULT_ANDROID_ROOT;
  const normalized = trimmed.replace(/\\/g, "/").replace(/\/+$/, "");
  return normalized || "/";
}

function parentOf(p: string): string {
  const clean = normalizeAndroidPath(p);
  if (clean === "/") return "/";
  const idx = clean.lastIndexOf("/");
  return idx <= 0 ? "/" : clean.slice(0, idx);
}

const useStyles = makeStyles({
  topRow: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    minWidth: 0,
  },
  pathField: {
    flex: 1,
    minWidth: 0,
  },
  chips: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    overflowX: "auto",
    overflowY: "hidden",
    padding: "2px 0",
    scrollbarWidth: "none",
    "::-webkit-scrollbar": { display: "none" },
  },
  chip: {
    display: "inline-flex",
    alignItems: "center",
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
    fontFamily: "inherit",
  },
  chipOn: {
    backgroundColor: c.selected,
    color: c.text,
    borderTopColor: c.text3,
    borderRightColor: c.text3,
    borderBottomColor: c.text3,
    borderLeftColor: c.text3,
    fontWeight: 600,
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    minHeight: "180px",
    maxHeight: "42dvh",
    overflowY: "auto",
    overflowX: "hidden",
    padding: "4px",
    borderRadius: "10px",
    backgroundColor: c.infoPanel,
    border: `1px solid ${c.divider}`,
  },
  item: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    width: "100%",
    minHeight: "44px",
    padding: "8px 10px",
    border: "none",
    borderRadius: "8px",
    backgroundColor: "transparent",
    color: c.text,
    fontSize: "14px",
    lineHeight: "20px",
    fontFamily: "inherit",
    textAlign: "left",
    cursor: "pointer",
    ":hover": { backgroundColor: c.hover },
  },
  itemName: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  empty: {
    padding: "24px 12px",
    textAlign: "center",
    fontSize: "13px",
    color: c.text3,
  },
  hint: {
    padding: "4px 2px",
    fontSize: "12px",
    lineHeight: "16px",
    color: c.text3,
  },
  error: {
    padding: "12px",
    fontSize: "12px",
    lineHeight: "16px",
    color: c.text2,
  },
});

export function FolderPickerHost() {
  const s = useStyles();
  const [req, setReq] = useState<PickerRequest | null>(null);
  const [path, setPath] = useState(DEFAULT_ANDROID_ROOT);
  const [draft, setDraft] = useState(DEFAULT_ANDROID_ROOT);
  const [dirs, setDirs] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // Select this folder: WinDM checks it can write there first (Android only allows Download and its folders).
  const [pickError, setPickError] = useState("");
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    activeListener = (next) => {
      setReq(next);
      setPickError("");
      if (next) {
        const start = normalizeAndroidPath(next.initial);
        setPath(start);
        setDraft(start);
      }
    };
    return () => {
      activeListener = null;
    };
  }, []);

  useEffect(() => {
    if (!req) return;
    let alive = true;
    setLoading(true);
    setError("");
    api
      .listDirs(path)
      .then((list) => {
        if (!alive) return;
        setDirs(Array.isArray(list) ? list : []);
      })
      .catch((e) => {
        if (!alive) return;
        setDirs([]);
        setError(String(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [req, path]);

  const finish = (result: string | null) => {
    if (req) {
      pendingResolve = null;
      req.resolve(result);
    }
    setReq(null);
  };

  if (!req) return null;

  const parent = parentOf(path);

  return (
    <Dialog
      open
      onClose={() => finish(null)}
      title="Choose folder"
      width={520}
      footer={
        <>
          <Button onClick={() => finish(null)}>Cancel</Button>
          <Button
            look="primary"
            disabled={!draft.trim() || checking}
            onClick={async () => {
              const chosen = normalizeAndroidPath(draft);
              setChecking(true);
              setPickError("");
              try {
                await api.checkFolder(chosen);
                finish(chosen);
              } catch (e) {
                setPickError(String(e));
              } finally {
                setChecking(false);
              }
            }}
          >
            Select this folder
          </Button>
        </>
      }
    >
      <div className={s.topRow}>
        <Button
          look="icon"
          label="Up"
          icon={<I.Back size={16} />}
          disabled={path === "/" || path === STORAGE_ROOT}
          onClick={() => {
            setPath(parent);
            setDraft(parent);
          }}
        />
        <Field
          className={s.pathField}
          value={draft}
          aria-label="Folder path"
          onChange={(_, d) => setDraft(d.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && draft.trim()) {
              e.preventDefault();
              const next = normalizeAndroidPath(draft);
              setPath(next);
              setDraft(next);
            }
          }}
        />
      </div>

      <div className={s.chips} role="list" aria-label="Quick folders">
        {QUICK_PATHS.map((q) => {
          const active = path === q.path;
          return (
            <button
              key={q.path}
              type="button"
              data-mobile-touch=""
              className={mergeClasses(s.chip, active && s.chipOn)}
              onClick={() => {
                setPath(q.path);
                setDraft(q.path);
              }}
            >
              {q.label}
            </button>
          );
        })}
      </div>

      {pickError ? <div className={s.error}>{pickError}</div> : <div className={s.hint}>WinDM saves into Download or a folder inside it.</div>}

      <div className={s.list} role="list" aria-label="Subfolders">
        {loading ? (
          <div className={s.empty}>
            <Spinner size="tiny" label="Loading folders…" labelPosition="after" />
          </div>
        ) : error ? (
          <div className={s.error}>
            Couldn&apos;t list subfolders ({error}). You can still select this path or pick a quick folder above.
          </div>
        ) : dirs.length === 0 ? (
          <div className={s.empty}>No subfolders</div>
        ) : (
          dirs.map((name) => {
            const next = `${path === "/" ? "" : path}/${name}`;
            return (
              <button
                key={name}
                type="button"
                data-mobile-touch=""
                className={s.item}
                onClick={() => {
                  setPath(next);
                  setDraft(next);
                }}
              >
                <I.Folder size={18} />
                <span className={s.itemName}>{name}</span>
                <I.ChevronRight size={16} />
              </button>
            );
          })
        )}
      </div>
    </Dialog>
  );
}
