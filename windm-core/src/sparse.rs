//! Sparse files (owner, FEEDBACK #14): a download reserves its full size so the connections can write at their own
//! offsets. Android's file systems (ext4, f2fs) already only use disk space for the parts really written, so there is
//! nothing to do here; kept as one call so the download code stays the same.

/// No-op on Android (see above).
pub fn make_sparse(_file: &std::fs::File, _free: &[(u64, u64)]) {}
