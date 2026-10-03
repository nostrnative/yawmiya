//! Storage backends for account secrets.
//!
//! Every backend is keyed by [`Handle::storage_id`](super::handle::Handle::storage_id),
//! which is validated hex plus a fixed slot name, so it is safe as a file name.

use std::path::{Path, PathBuf};

/// A place secrets can be written to and read back from.
pub trait SecretBackend: Send + Sync {
    /// Short name for logs ("keychain", "file").
    fn name(&self) -> &'static str;
    fn get(&self, id: &str) -> Result<Option<String>, String>;
    fn set(&self, id: &str, secret: &str) -> Result<(), String>;
    /// Deleting a missing entry is not an error.
    fn delete(&self, id: &str) -> Result<(), String>;
}

/// One owner-only file per secret under `dir`.
///
/// Used on Android / iOS, where the app data dir is private to the app, and on
/// desktop whenever the OS keychain is unavailable.
pub struct FileBackend {
    dir: PathBuf,
}

impl FileBackend {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn path_for(&self, id: &str) -> Result<PathBuf, String> {
        let safe = !id.is_empty()
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_')
            && !id.starts_with('.');
        if !safe {
            return Err(format!("Refusing unsafe secret id {id:?}"));
        }
        Ok(self.dir.join(format!("{id}.secret")))
    }

    fn ensure_dir(&self) -> Result<(), String> {
        std::fs::create_dir_all(&self.dir)
            .map_err(|e| format!("create {}: {e}", self.dir.display()))?;
        restrict_permissions(&self.dir, 0o700)
    }
}

impl SecretBackend for FileBackend {
    fn name(&self) -> &'static str {
        "file"
    }

    fn get(&self, id: &str) -> Result<Option<String>, String> {
        let path = self.path_for(id)?;
        match std::fs::read_to_string(&path) {
            Ok(secret) => Ok(Some(secret)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("read {}: {e}", path.display())),
        }
    }

    fn set(&self, id: &str, secret: &str) -> Result<(), String> {
        let path = self.path_for(id)?;
        self.ensure_dir()?;
        let tmp = path.with_extension("secret.tmp");
        let _ = std::fs::remove_file(&tmp);
        write_private(&tmp, secret.as_bytes())?;
        std::fs::rename(&tmp, &path).map_err(|e| format!("save {}: {e}", path.display()))
    }

    fn delete(&self, id: &str) -> Result<(), String> {
        let path = self.path_for(id)?;
        match std::fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("delete {}: {e}", path.display())),
        }
    }
}

#[cfg(unix)]
fn write_private(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    let mut f = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)
        .map_err(|e| format!("open {}: {e}", path.display()))?;
    f.write_all(bytes)
        .and_then(|()| f.sync_all())
        .map_err(|e| format!("write {}: {e}", path.display()))
}

#[cfg(not(unix))]
fn write_private(path: &Path, bytes: &[u8]) -> Result<(), String> {
    // Windows: the per-user AppData ACL already limits access to the owner.
    std::fs::write(path, bytes).map_err(|e| format!("write {}: {e}", path.display()))
}

#[cfg(unix)]
fn restrict_permissions(path: &Path, mode: u32) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode))
        .map_err(|e| format!("chmod {}: {e}", path.display()))
}

#[cfg(not(unix))]
fn restrict_permissions(_path: &Path, _mode: u32) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn set_get_delete_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let backend = FileBackend::new(dir.path().join("secrets"));
        assert_eq!(backend.get("abc.signer").unwrap(), None);
        backend.set("abc.signer", "nsec1secret").unwrap();
        assert_eq!(
            backend.get("abc.signer").unwrap().as_deref(),
            Some("nsec1secret")
        );
        backend.set("abc.signer", "nsec1other").unwrap();
        assert_eq!(
            backend.get("abc.signer").unwrap().as_deref(),
            Some("nsec1other")
        );
        backend.delete("abc.signer").unwrap();
        assert_eq!(backend.get("abc.signer").unwrap(), None);
        backend.delete("abc.signer").unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn files_and_dir_are_owner_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let backend = FileBackend::new(dir.path().join("secrets"));
        backend.set("abc.client", "nsec1secret").unwrap();
        let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(backend.dir()), 0o700);
        assert_eq!(mode(&backend.dir().join("abc.client.secret")), 0o600);
    }

    #[test]
    fn rejects_path_traversal_ids() {
        let dir = tempfile::tempdir().unwrap();
        let backend = FileBackend::new(dir.path());
        for bad in ["", "../x", "a/b", ".hidden", "a\\b"] {
            assert!(backend.set(bad, "s").is_err(), "{bad}");
            assert!(backend.get(bad).is_err(), "{bad}");
        }
    }
}
