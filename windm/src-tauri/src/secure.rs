//! Small secrets kept on disk (a download's browser cookies, the proxy login): AES-256-GCM with a key kept in the
//! Android Keystore (`SecureStore.kt`), so the files are useless off the device. In tests on a PC the file is written
//! readable only by its owner.

/// Marks an Android Keystore-encrypted file; files without it were written by builds before encryption.
#[cfg(any(target_os = "android", test))]
const KEYSTORE_MAGIC: &[u8] = b"WDMK1";

/// Android: never falls back to writing the secret in the clear: `None` (not saved) when the Keystore refuses.
#[cfg(target_os = "android")]
pub fn protect(data: &[u8]) -> Option<Vec<u8>> {
    let sealed = crate::android::keystore("protect", data)?;
    Some([KEYSTORE_MAGIC, &sealed].concat())
}

#[cfg(target_os = "android")]
pub fn unprotect(data: &[u8]) -> Option<Vec<u8>> {
    match split_sealed(data) {
        Some(sealed) => crate::android::keystore("unprotect", sealed),
        // Written in the clear by an Android build before 2026-12-10: still read; the next save encrypts it.
        None => Some(data.to_vec()),
    }
}

/// The encrypted part of an Android secret file, or `None` for an older file written in the clear.
#[cfg(any(target_os = "android", test))]
fn split_sealed(data: &[u8]) -> Option<&[u8]> {
    data.strip_prefix(KEYSTORE_MAGIC)
}

/// Tests on a PC: no Keystore there; the file is written readable only by its owner (`save`).
#[cfg(not(target_os = "android"))]
pub fn protect(data: &[u8]) -> Option<Vec<u8>> {
    Some(data.to_vec())
}

#[cfg(not(target_os = "android"))]
pub fn unprotect(data: &[u8]) -> Option<Vec<u8>> {
    Some(data.to_vec())
}

/// Write a secret to `path`: encrypted with the Android Keystore, and readable only by WinDM.
pub fn save(path: &std::path::Path, data: &[u8]) -> Option<()> {
    std::fs::create_dir_all(path.parent()?).ok()?;
    std::fs::write(path, protect(data)?).ok()?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600)).ok()?;
    }
    Some(())
}

pub fn load(path: &std::path::Path) -> Option<Vec<u8>> {
    unprotect(&std::fs::read(path).ok()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn android_files_are_told_apart_by_their_mark() {
        assert_eq!(split_sealed(b"WDMK1\x01\x02"), Some(&b"\x01\x02"[..]));
        assert_eq!(split_sealed(b"{\"cookies\":\"a=b\"}"), None, "older plain file");
        assert_eq!(split_sealed(b""), None);
    }

    #[test]
    fn save_and_load_round_trip() {
        let path = std::env::temp_dir().join(format!("windm-secure-{}", uuid::Uuid::new_v4().simple())).join("s.bin");
        save(&path, b"secret").unwrap();
        assert_eq!(load(&path).as_deref(), Some(&b"secret"[..]));
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }
}
