import { useEffect, useRef, useState } from "react";
import { makeStyles, tokens } from "@fluentui/react-components";
import { api, AppState, Task } from "./api";
import { AddWindow, VideoConfirmDialog } from "./fileinfo";
import { DownloadWindow } from "./downloadwindow";
import { useLiveTask } from "./taskstore";
import { LoginWindow, type PendingLogin } from "./login";
import { LimitWindow } from "./limit";
import { DialogRoot, DialogShell } from "./ui/Dialog";
import { Button } from "./ui/Button";
import { I } from "./icons";
import { c } from "./theme";

/** The app's windows, shown over the page: Add download, Download video, a download's window, and the prompts the
 * engine raises ("open-window": `login` when a site asks to sign in, `limit` when the download limit is reached; their
 * details come from `window_payload`). */
export type MobileModal =
  | { kind: "add"; url: string }
  | { kind: "video"; url: string }
  | { kind: "dl"; taskId: string; task?: Task }
  | { kind: "login"; id: string; nonce?: number }
  | { kind: "limit"; id: string; nonce?: number };

const useStyles = makeStyles({
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    padding: "6px 8px 6px 16px",
    borderBottom: `1px solid ${c.divider}`,
    flexShrink: 0,
  },
  title: {
    fontSize: "14px",
    lineHeight: "20px",
    fontWeight: tokens.fontWeightSemibold,
    color: c.text,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  bodyWrap: {
    minWidth: 0,
    overflowX: "hidden",
  },
  missing: {
    padding: "20px 16px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    alignItems: "flex-start",
    color: c.text2,
    fontSize: "13px",
  },
});

const TITLES: Record<MobileModal["kind"], string> = {
  add: "Add download",
  video: "Download video",
  dl: "Download",
  login: "Sign in",
  limit: "Download limit reached",
};

export function MobileWindowHost({
  modal,
  state,
  tasks,
  onClose,
  onChange,
  onOpenSettings,
}: {
  modal: MobileModal | null;
  state: AppState | null;
  tasks: Task[];
  onClose: () => void;
  onChange: (next: MobileModal | null) => void;
  onOpenSettings?: (page: string) => void;
}) {
  const s = useStyles();
  // A prompt's details (login, limit), read again each time the engine raises it.
  const promptId = modal?.kind === "login" || modal?.kind === "limit" ? modal.id : null;
  const promptNonce = modal?.kind === "login" || modal?.kind === "limit" ? modal.nonce : undefined;
  const [payload, setPayload] = useState<unknown>(null);
  useEffect(() => {
    setPayload(null);
    if (!promptId) return;
    api.windowPayload(promptId).then(setPayload, () => setPayload(null));
  }, [promptId, promptNonce]);
  const dlTaskId = modal?.kind === "dl" ? modal.taskId : null;
  const liveTask = dlTaskId ? tasks.find((t) => t.id === dlTaskId) : undefined;
  // Progress comes from the task store: the app's state only changes when a download starts, stops or fails
  // (listenMainTasks), so the window showed 0 % while the list's row moved (device test 2026-12-10).
  const dlTask = useLiveTask(modal?.kind === "dl" ? (liveTask ?? modal.task) : undefined);
  const sawLiveTask = useRef(false);

  useEffect(() => {
    sawLiveTask.current = false;
  }, [dlTaskId]);

  useEffect(() => {
    if (!dlTaskId) return;
    if (liveTask) {
      sawLiveTask.current = true;
    } else if (sawLiveTask.current) {
      onClose();
    }
  }, [dlTaskId, liveTask, onClose]);

  if (!modal || !state) return null;

  const afterStart = (t?: Task | null) => {
    if (t && state.settings.showDownloadWindow) {
      onChange({ kind: "dl", taskId: t.id, task: t });
    } else {
      onClose();
    }
  };

  const openVideo = (u: string) => onChange({ kind: "video", url: u });


  return (
    <DialogRoot open onOpenChange={(o) => !o && onClose()}>
      <DialogShell
        aria-label={TITLES[modal.kind]}
        showCloseButton={false}
        className="gap-0 p-0 sm:max-w-none"
        style={{
          width: "calc(100vw - 16px)",
          maxWidth: "580px",
          maxHeight: "calc(100dvh - 24px)",
          overflowY: "auto",
          overflowX: "hidden",
        }}
      >
        <div className={s.header}>
          <span className={s.title}>{TITLES[modal.kind]}</span>
          <Button look="icon" label="Close" icon={<I.Close size={18} />} onClick={onClose} style={{ minWidth: 40, minHeight: 40 }} />
        </div>
        <div className={s.bodyWrap}>
          {modal.kind === "add" && (
            <AddWindow
              inApp
              pending={{ id: "mobile-add", url: modal.url }}
              settings={state.settings}
              queues={state.queues}
              tasks={tasks}
              onClose={onClose}
              onOpenVideo={openVideo}
              onDone={afterStart}
            />
          )}
          {modal.kind === "video" && (
            <VideoConfirmDialog
              inApp
              pending={{
                id: "mobile-video",
                url: modal.url,
                quality: "best",
                title: null,
                thumbnail: null,
                site: null,
                label: null,
                size: null,
              }}
              settings={state.settings}
              queues={state.queues}
              tasks={tasks}
              onClose={onClose}
              onDone={afterStart}
            />
          )}
          {modal.kind === "login" && payload !== null && <LoginWindow inApp pending={payload as PendingLogin} onClose={onClose} />}
          {modal.kind === "limit" && payload !== null && (
            <LimitWindow inApp taskId={(payload as { taskId: string }).taskId} state={state} onClose={onClose} onOpenSettings={onOpenSettings} />
          )}
          {modal.kind === "dl" &&
            (dlTask ? (
              <DownloadWindow inApp task={dlTask} settings={state.settings} onClose={onClose} />
            ) : (
              <div className={s.missing}>
                <span>This download is no longer in your list.</span>
                <Button onClick={onClose}>Close</Button>
              </div>
            ))}
        </div>
      </DialogShell>
    </DialogRoot>
  );
}
