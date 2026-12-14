//! Starting waiting downloads up to "Downloads at the same time", "Download limit reached", and the "when all
//! finish" action (close WinDM). Queues and the scheduler were removed on 2026-12-11 (owner: the phone app stays
//! simple: downloads, videos, file hosts, the Site grabber and torrents).

use crate::lock::Lock;
use super::*;

impl Engine {
    /// Close WinDM / sleep / shut down after 60 seconds, unless cancelled
    /// (the app shows a countdown banner with Cancel).
    pub(super) fn pending_action(self: &Arc<Self>, title: String, action: &str) {
        #[derive(Serialize, Clone)]
        struct Pending {
            title: String,
            action: String,
            seconds: u64,
        }
        self.action_cancelled.store(false, Ordering::Release);
        let _ = self.app.emit("pending-action", Pending { title, action: action.to_string(), seconds: 60 });
        let engine = self.clone();
        let action = action.to_string();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(60)).await;
            if !engine.action_cancelled.load(Ordering::Acquire) {
                engine.do_action(&action);
            }
        });
    }

    pub fn cancel_queue_action(&self) {
        self.action_cancelled.store(true, Ordering::Release);
    }

    pub(super) fn do_action(&self, action: &str) {
        // A phone can't be put to sleep or shut down by an app: "exit" (close WinDM) is the only action.
        if action == "exit" {
            self.app.exit(0);
        }
    }

    /// Start waiting downloads up to "Downloads at the same time". One limit for files, videos, music and torrents
    /// together (owner, 2026-11-28, `docs/plans/limit-dialog.md`): a downloading torrent counts like a file, a
    /// seeding one doesn't (its status is Seeding).
    pub(super) fn schedule(self: &Arc<Self>) {
        let max = self.settings().max_concurrent.max(1);
        loop {
            let next = {
                let mut tasks = self.tasks.locked();
                let busy = tasks.iter().filter(|t| t.status == Status::Downloading).count();
                if busy >= max {
                    return;
                }
                let Some(i) = tasks.iter().position(|t| t.status == Status::Queued) else { return };
                let t = &mut tasks[i];
                t.status = Status::Downloading;
                t.speed = 0.0;
                // Shown at once (owner): the first bytes can take a few seconds.
                if t.kind != Kind::Torrent {
                    t.stage = Some("Connecting".into());
                }
                t.clone()
            };
            if next.kind == Kind::Torrent {
                self.changed();
                self.save();
                let engine = self.clone();
                tauri::async_runtime::spawn(async move { engine.torrent_start(&next).await });
                continue;
            }
            let cancel = CancellationToken::new();
            self.active.locked().insert(next.id.clone(), cancel.clone());
            self.changed();
            crate::errors::note(&self.app, area_of(next.kind), &next.url, "Download started");
            let engine = self.clone();
            tauri::async_runtime::spawn(async move { engine.run(next, cancel).await });
        }
    }

    /// Downloads running now: what "Downloads at the same time" counts.
    pub(super) fn busy_downloads(&self) -> usize {
        self.tasks().iter().filter(|t| t.status == Status::Downloading).count()
    }

    /// "Download limit reached" (owner, 2026-11-28, `docs/plans/limit-dialog.md`): a download just added with "start"
    /// is still Waiting because the limit is full. One window at a time; it starts by itself when one finishes.
    /// Checked a moment later: a browser download is added, then hidden while its Download file window asks (that
    /// window's Start checks again, `answer_prestarted`). Async also because opening a window from a sync caller
    /// deadlocks on Windows (v1.8 test #64).
    pub(crate) fn limit_check(self: &Arc<Self>, id: &str) {
        let (engine, id) = (self.clone(), id.to_string());
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(300)).await;
            let Some(t) = engine.task(&id) else { return };
            if t.hidden || t.status != Status::Queued || engine.busy_downloads() < engine.settings().max_concurrent.max(1) {
                return;
            }
            engine.window_payloads.locked().insert("now".into(), serde_json::json!({ "taskId": t.id }));
            // Already showing (a playlist or a page of links adds many at once): it says the newest one instead of
            // keeping old words (owner, 2026-11-29: it named a download that was running by then).
            // Already showing: the page reads the payload again and names the newest one.
            crate::show_window(&engine.app, "limit", "now");
        });
    }
}

/// The Activity list's area for a download kind (owner, #144).
pub(super) fn area_of(kind: Kind) -> &'static str {
    match kind {
        Kind::File => "Downloader",
        Kind::Video | Kind::Social => "Video",
        Kind::Torrent => "Torrents",
    }
}
