//! System notifications (Settings › Notifications & sounds, owner 2026-11-29): only while WinDM isn't on screen,
//! only for the events left on. Tauri's notification plugin
//! (https://v2.tauri.app/plugin/notification/) shows them as Android notifications.

use crate::engine::Settings;
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

#[derive(Clone, Copy)]
pub enum Event {
    Finished,
    Failed,
    TorrentFinished,
    QueueFinished,
}

/// Title for each event (the body says which file, torrent or queue).
fn title(e: Event) -> &'static str {
    match e {
        Event::Finished => "Download finished",
        Event::Failed => "Download failed",
        Event::TorrentFinished => "Torrent finished",
        Event::QueueFinished => "Queue finished",
    }
}

fn wanted(s: &Settings, e: Event) -> bool {
    s.notify_windows
        && match e {
            Event::Finished => s.notify_finished,
            Event::Failed => s.notify_failed,
            Event::TorrentFinished => s.notify_torrent,
            Event::QueueFinished => s.notify_queue,
        }
}

/// The main window is showing (not hidden in the tray, not minimized): WinDM's own toasts cover it then.
fn on_screen(app: &AppHandle) -> bool {
    let _ = app;
    #[cfg(target_os = "android")]
    return crate::android::is_foreground();
    // Tests on a PC: always "on screen" (no system notifications).
    #[cfg(not(target_os = "android"))]
    true
}

pub fn send(app: &AppHandle, settings: &Settings, e: Event, body: &str) {
    if !wanted(settings, e) || on_screen(app) {
        return;
    }
    let _ = app.notification().builder().title(title(e)).body(body).show();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn main_switch_and_each_event_choice_both_count() {
        let mut s = Settings::default();
        assert!(wanted(&s, Event::Finished));
        s.notify_failed = false;
        assert!(!wanted(&s, Event::Failed));
        assert!(wanted(&s, Event::QueueFinished));
        s.notify_windows = false;
        assert!(!wanted(&s, Event::QueueFinished));
    }
}
