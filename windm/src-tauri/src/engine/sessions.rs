//! What the browser handed over with a download (cookies, referrer), YouTube's bot-check cookies, video tools.

use super::*;

impl Engine {
    pub(super) fn session_path(id: &str) -> PathBuf {
        let safe: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
        data_dir().join("sessions").join(format!("{safe}.bin"))
    }

    /// Keep a download's browser session (encrypted with DPAPI on Windows) so it can
    /// resume after a restart. Removed when the download finishes or is deleted.
    pub fn attach_session(&self, task_id: &str, session: &windm_core::ipc::BrowserSession) {
        if session.cookie.is_none() && session.referrer.is_none() && session.user_agent.is_none() {
            return;
        }
        if let Ok(json) = serde_json::to_vec(session) {
            let _ = crate::secure::save(&Self::session_path(task_id), &json);
        }
    }

    pub fn session_of(&self, task_id: &str) -> Option<windm_core::ipc::BrowserSession> {
        serde_json::from_slice(&crate::secure::load(&Self::session_path(task_id))?).ok()
    }

    pub fn drop_session(&self, task_id: &str) {
        let _ = std::fs::remove_file(Self::session_path(task_id));
    }

    /// Add a download that uses the browser's session: added paused, the session saved,
    /// then started, so no request ever goes out without it.
    #[allow(clippy::too_many_arguments)]
    pub fn add_with_session(
        self: &Arc<Self>,
        url: String,
        file_name: Option<String>,
        directory: Option<PathBuf>,
        start: bool,
        queue: Option<String>,
        session: Option<windm_core::ipc::BrowserSession>,
    ) -> Task {
        let Some(session) = session else { return self.add(url, file_name, directory, None, start, queue, None) };
        let task = self.add(url, file_name, directory, None, false, queue.clone(), None);
        self.attach_session(&task.id, &session);
        if let Some(size) = session.size {
            self.update(&task.id, |t| t.total = t.total.or(Some(size)));
        }
        if start && queue.is_none() {
            self.resume(&task.id);
            self.limit_check(&task.id); // Download limit reached, like any other download added with start
        }
        self.task(&task.id).unwrap_or(task)
    }

    /// YouTube's bot check in WinDM's words.
    pub fn bot_check_text(&self, _used_cookies: bool, _from_app: bool) -> String {
        "YouTube wants to check this network. Try again later or on another network.".into()
    }
}
