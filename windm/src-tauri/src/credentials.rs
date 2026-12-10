//! The proxy's user name and password (Round H, 2026-11-30): never in settings.json, but in a small file encrypted
//! with the Android Keystore.

/// A small file in WinDM's private folder, encrypted with the Android Keystore (`secure.rs`).
mod imp {
    fn path() -> std::path::PathBuf {
        crate::engine::data_dir().join("proxy-login.bin")
    }
    pub fn save(user: &str, password: &str) -> Result<(), String> {
        let json = serde_json::to_vec(&(user, password)).map_err(|e| e.to_string())?;
        crate::secure::save(&path(), &json).ok_or_else(|| "Couldn't store the login securely on this device".to_string())
    }
    pub fn load() -> Option<(String, String)> {
        serde_json::from_slice(&crate::secure::load(&path())?).ok()
    }
    pub fn delete() {
        let _ = std::fs::remove_file(path());
    }
}

/// Saves the proxy login; an empty user name removes it.
pub fn save_proxy_login(user: &str, password: &str) -> Result<(), String> {
    if user.trim().is_empty() {
        imp::delete();
        return Ok(());
    }
    imp::save(user.trim(), password)
}

pub fn proxy_login() -> Option<(String, String)> {
    imp::load().filter(|(u, _)| !u.is_empty())
}
