//! Small shared pieces: a download's session details (cookies, referrer, browser name), a constant-time secret
//! compare (the aria2 RPC's secret code) and safe file names.

use serde::{Deserialize, Serialize};

/// The browser's session for one download: its cookies for that link, the page it came
/// from, the browser's identity, and the name, size and type the browser already knows.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct BrowserSession {
    #[serde(default)]
    pub cookie: Option<String>,
    #[serde(default)]
    pub referrer: Option<String>,
    #[serde(default)]
    pub user_agent: Option<String>,
    #[serde(default)]
    pub size: Option<u64>,
    #[serde(default)]
    pub mime: Option<String>,
}

/// Compares two secrets in constant time.
pub fn token_matches(given: &str, expected: &str) -> bool {
    let (a, b) = (given.as_bytes(), expected.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// A file name that is safe to save: no folders, no `..`, none of the characters or names FAT/exFAT storage (SD
/// cards) refuses, no trailing dots or spaces, at most 200 characters.
pub fn clean_file_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or("");
    let mut s: String = last
        .chars()
        .map(|c| if c.is_control() || r#"<>:"|?*"#.contains(c) { '_' } else { c })
        .collect();
    s = s.trim().trim_end_matches(['.', ' ']).to_string();
    if s.chars().count() > 200 {
        let (stem, ext) = match s.rsplit_once('.') {
            Some((a, b)) if b.len() <= 10 => (a.to_string(), format!(".{b}")),
            _ => (s.clone(), String::new()),
        };
        s = stem.chars().take(200 - ext.chars().count()).collect::<String>() + &ext;
    }
    let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str())
        || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4 && stem.as_bytes()[3].is_ascii_digit());
    if reserved {
        s = format!("_{s}");
    }
    if s.is_empty() || s == "." || s == ".." {
        "download".to_string()
    } else {
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clean_file_name_keeps_files_inside_their_folder() {
        assert_eq!(clean_file_name("..\\..\\Windows\\evil.dll"), "evil.dll");
        assert_eq!(clean_file_name("C:\\Users\\me\\Startup\\run.exe"), "run.exe");
        assert_eq!(clean_file_name("../../etc/passwd"), "passwd");
        assert_eq!(clean_file_name(".."), "download");
        assert_eq!(clean_file_name("con.txt"), "_con.txt");
        assert_eq!(clean_file_name("COM1"), "_COM1");
        assert_eq!(clean_file_name("report. "), "report");
        assert_eq!(clean_file_name("a<b>c?.mkv"), "a_b_c_.mkv");
        assert_eq!(clean_file_name("The.Wind.Rises.mkv"), "The.Wind.Rises.mkv");
        assert!(clean_file_name(&"x".repeat(400)).len() <= 200);
    }

    #[test]
    fn token_compare() {
        assert!(token_matches("abc", "abc"));
        assert!(!token_matches("abd", "abc"));
        assert!(!token_matches("ab", "abc"));
    }
}
