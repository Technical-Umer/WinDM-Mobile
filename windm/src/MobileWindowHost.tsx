import { useEffect, useRef } from "react";
import { makeStyles, tokens } from "@fluentui/react-components";
import { AppState, isPlaylist, isSpotify, Task, typeFolder } from "./api";
import { AddWindow, VideoConfirmDialog } from "./fileinfo";
import { PlaylistWindow } from "./playlist";
import { SpotifyWindow } from "./spotify";
import { DownloadWindow } from "./downloadwindow";
import { DialogRoot, DialogShell } from "./ui/Dialog";
import { Button } from "./ui/Button";
import { I } from "./icons";
import { c } from "./theme";

export type MobileModal =
  | { kind: "add"; url: string }
  | { kind: "video"; url: string }
  | { kind: "playlist"; url: string }
  | { kind: "spotify"; url: string }
  | { kind: "dl"; taskId: string; task?: Task };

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
  playlist: "Download playlist",
  spotify: "Download audio",
  dl: "Download",
};

export function MobileWindowHost({
  modal,
  state,
  tasks,
  onClose,
  onChange,
}: {
  modal: MobileModal | null;
  state: AppState | null;
  tasks: Task[];
  onClose: () => void;
  onChange: (next: MobileModal | null) => void;
}) {
  const s = useStyles();
  const dlTaskId = modal?.kind === "dl" ? modal.taskId : null;
  const liveTask = dlTaskId ? tasks.find((t) => t.id === dlTaskId) : undefined;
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

  const openVideo = (u: string) => {
    onChange(
      isSpotify(u)
        ? { kind: "spotify", url: u }
        : isPlaylist(u)
          ? { kind: "playlist", url: u }
          : { kind: "video", url: u },
    );
  };

  const dlTask = modal.kind === "dl" ? (liveTask ?? modal.task) : undefined;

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
              isAndroid={state.platform === "android"}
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
              tools={state.tools}
              tasks={tasks}
              onClose={onClose}
              onDone={afterStart}
            />
          )}
          {modal.kind === "playlist" && (
            <PlaylistWindow
              inApp
              pending={{
                id: "mobile-playlist",
                url: modal.url,
                folder: typeFolder(state.settings.downloadDir, "video"),
                musicFolder: typeFolder(state.settings.downloadDir, "music"),
              }}
              settings={state.settings}
              queues={state.queues}
              onClose={onClose}
              onDone={onClose}
            />
          )}
          {modal.kind === "spotify" && (
            <SpotifyWindow
              inApp
              pending={{
                id: "mobile-spotify",
                url: modal.url,
                folder: typeFolder(state.settings.downloadDir, "music"),
              }}
              settings={state.settings}
              queues={state.queues}
              onClose={onClose}
              onDone={afterStart}
            />
          )}
          {modal.kind === "dl" &&
            (dlTask ? (
              <DownloadWindow inApp isAndroid={state.platform === "android"} task={dlTask} settings={state.settings} onClose={onClose} />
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
