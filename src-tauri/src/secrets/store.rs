//! Keychain-first secret store with a private-file fallback.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use super::backend::{FileBackend, SecretBackend};
use super::handle::{Handle, Slot, is_handle};

const BACKEND_ENV: &str = "YAWMIYA_SECRET_BACKEND";

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn platform_keychain(service: &str, file_only: bool) -> Option<Box<dyn SecretBackend>> {
    if file_only {
        return None;
    }
    Some(Box::new(super::keychain::KeychainBackend::new(service)))
}

/// Android / iOS: the app data dir is already private to the app.
#[cfg(any(target_os = "android", target_os = "ios"))]
fn platform_keychain(_service: &str, _file_only: bool) -> Option<Box<dyn SecretBackend>> {
    None
}

/// Stores account secrets in the OS keychain when there is one, otherwise in
/// owner-only files in the app data dir. Reads try both, so a secret written
/// to the fallback while the keychain was unavailable is never lost.
pub struct SecretStore {
    primary: Option<Box<dyn SecretBackend>>,
    fallback: Box<dyn SecretBackend>,
    /// Resolved secrets, so signing does not hit the keychain every time.
    cache: Mutex<HashMap<String, String>>,
}

impl SecretStore {
    pub fn new(primary: Option<Box<dyn SecretBackend>>, fallback: Box<dyn SecretBackend>) -> Self {
        Self {
            primary,
            fallback,
            cache: Mutex::new(HashMap::new()),
        }
    }

    /// Store backed only by private files in `dir` (mobile, tests).
    pub fn file_only(dir: impl AsRef<Path>) -> Self {
        Self::new(None, Box::new(FileBackend::new(dir.as_ref())))
    }

    /// The store for this platform: OS keychain on desktop, files on mobile.
    /// `dir` holds the fallback files; `service` names the keychain entries.
    ///
    /// Setting `YAWMIYA_SECRET_BACKEND=file` skips the keychain on desktop
    /// too: unsigned dev / E2E builds change code signature on every rebuild,
    /// and macOS would then block on a keychain access prompt.
    pub fn for_platform(dir: impl AsRef<Path>, service: &str) -> Self {
        let fallback = Box::new(FileBackend::new(dir.as_ref()));
        let file_only = std::env::var(BACKEND_ENV).is_ok_and(|v| v == "file");
        Self::new(platform_keychain(service, file_only), fallback)
    }

    fn cache(&self) -> std::sync::MutexGuard<'_, HashMap<String, String>> {
        self.cache.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub fn put(&self, handle: &Handle, secret: &str) -> Result<(), String> {
        let secret = secret.trim();
        if secret.is_empty() {
            return Err("Refusing to store an empty secret".to_string());
        }
        if is_handle(secret) {
            return Err("Refusing to store a secret handle as a secret".to_string());
        }
        let id = handle.storage_id();
        if self.put_primary(&id, secret) {
            // Drop any plaintext copy left by an earlier fallback write.
            if let Err(e) = self.fallback.delete(&id) {
                eprintln!("[secrets] could not remove fallback copy of {handle}: {e}");
            }
        } else {
            self.fallback.set(&id, secret)?;
        }
        self.cache().insert(id, secret.to_string());
        Ok(())
    }

    /// Write to the keychain and read it back. False means "use the fallback".
    fn put_primary(&self, id: &str, secret: &str) -> bool {
        let Some(primary) = &self.primary else {
            return false;
        };
        if let Err(e) = primary.set(id, secret) {
            eprintln!(
                "[secrets] {} unavailable, using file fallback: {e}",
                primary.name()
            );
            return false;
        }
        match primary.get(id) {
            Ok(Some(read)) if read == secret => true,
            other => {
                eprintln!(
                    "[secrets] {} did not return what was written ({}), using file fallback",
                    primary.name(),
                    other.err().unwrap_or_else(|| "mismatch".to_string())
                );
                let _ = primary.delete(id);
                false
            }
        }
    }

    pub fn get(&self, handle: &Handle) -> Result<Option<String>, String> {
        let id = handle.storage_id();
        if let Some(secret) = self.cache().get(&id) {
            return Ok(Some(secret.clone()));
        }
        let mut errors = Vec::new();
        let backends = self.primary.iter().chain(std::iter::once(&self.fallback));
        for backend in backends {
            match backend.get(&id) {
                Ok(Some(secret)) => {
                    self.cache().insert(id, secret.clone());
                    return Ok(Some(secret));
                }
                Ok(None) => {}
                Err(e) => errors.push(format!("{}: {e}", backend.name())),
            }
        }
        if errors.is_empty() {
            Ok(None)
        } else {
            Err(errors.join("; "))
        }
    }

    pub fn delete(&self, handle: &Handle) -> Result<(), String> {
        let id = handle.storage_id();
        self.cache().remove(&id);
        let errors: Vec<String> = self
            .primary
            .iter()
            .chain(std::iter::once(&self.fallback))
            .filter_map(|b| b.delete(&id).err().map(|e| format!("{}: {e}", b.name())))
            .collect();
        if errors.is_empty() {
            Ok(())
        } else {
            Err(errors.join("; "))
        }
    }

    /// Remove both of an account's secrets.
    pub fn delete_account(&self, pubkey: &str) -> Result<(), String> {
        let errors: Vec<String> = Slot::ALL
            .into_iter()
            .map(|slot| Handle::new(pubkey, slot).and_then(|h| self.delete(&h)))
            .filter_map(Result::err)
            .collect();
        if errors.is_empty() {
            Ok(())
        } else {
            Err(errors.join("; "))
        }
    }

    /// Resolver for [`crate::nostr::utils::set_secret_resolver`]: `None` for
    /// values that are not handles (raw keys stay usable during migration).
    pub fn resolve(&self, value: &str) -> Option<Result<String, String>> {
        let handle = match Handle::parse(value)? {
            Ok(handle) => handle,
            Err(e) => return Some(Err(e)),
        };
        Some(match self.get(&handle) {
            Ok(Some(secret)) => Ok(secret),
            Ok(None) => Err(format!(
                "No stored secret for {handle}. Remove this account and sign in again."
            )),
            Err(e) => Err(format!("Could not read the secret for {handle}: {e}")),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};

    const PK: &str = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

    /// In-memory stand-in for the OS keychain that can be switched off.
    #[derive(Clone, Default)]
    struct FakeKeychain {
        items: Arc<Mutex<HashMap<String, String>>>,
        down: Arc<AtomicBool>,
    }

    impl FakeKeychain {
        fn check(&self) -> Result<(), String> {
            if self.down.load(Ordering::SeqCst) {
                Err("no keychain".to_string())
            } else {
                Ok(())
            }
        }
    }

    impl SecretBackend for FakeKeychain {
        fn name(&self) -> &'static str {
            "fake-keychain"
        }
        fn get(&self, id: &str) -> Result<Option<String>, String> {
            self.check()?;
            Ok(self.items.lock().unwrap().get(id).cloned())
        }
        fn set(&self, id: &str, secret: &str) -> Result<(), String> {
            self.check()?;
            self.items
                .lock()
                .unwrap()
                .insert(id.to_string(), secret.to_string());
            Ok(())
        }
        fn delete(&self, id: &str) -> Result<(), String> {
            self.check()?;
            self.items.lock().unwrap().remove(id);
            Ok(())
        }
    }

    fn handle(slot: Slot) -> Handle {
        Handle::new(PK, slot).unwrap()
    }

    fn store_with(keychain: &FakeKeychain, dir: &Path) -> SecretStore {
        SecretStore::new(
            Some(Box::new(keychain.clone())),
            Box::new(FileBackend::new(dir)),
        )
    }

    #[test]
    fn prefers_keychain_and_leaves_no_file() {
        let dir = tempfile::tempdir().unwrap();
        let keychain = FakeKeychain::default();
        let store = store_with(&keychain, dir.path());
        store.put(&handle(Slot::Signer), "nsec1secret").unwrap();
        assert_eq!(
            keychain
                .items
                .lock()
                .unwrap()
                .get(&handle(Slot::Signer).storage_id()),
            Some(&"nsec1secret".to_string())
        );
        let files = FileBackend::new(dir.path());
        assert_eq!(files.get(&handle(Slot::Signer).storage_id()).unwrap(), None);
    }

    #[test]
    fn falls_back_to_file_when_keychain_is_down_and_still_reads_it() {
        let dir = tempfile::tempdir().unwrap();
        let keychain = FakeKeychain::default();
        keychain.down.store(true, Ordering::SeqCst);
        let store = store_with(&keychain, dir.path());
        store.put(&handle(Slot::Client), "nsec1client").unwrap();

        // A fresh store (new app run, empty cache) still finds it, whether the
        // keychain is still down or came back.
        let fresh = store_with(&keychain, dir.path());
        assert_eq!(
            fresh.get(&handle(Slot::Client)).unwrap().as_deref(),
            Some("nsec1client")
        );
        keychain.down.store(false, Ordering::SeqCst);
        let fresh = store_with(&keychain, dir.path());
        assert_eq!(
            fresh.get(&handle(Slot::Client)).unwrap().as_deref(),
            Some("nsec1client")
        );
    }

    #[test]
    fn rewriting_once_the_keychain_is_back_removes_the_file_copy() {
        let dir = tempfile::tempdir().unwrap();
        let keychain = FakeKeychain::default();
        keychain.down.store(true, Ordering::SeqCst);
        store_with(&keychain, dir.path())
            .put(&handle(Slot::Signer), "nsec1secret")
            .unwrap();
        keychain.down.store(false, Ordering::SeqCst);
        store_with(&keychain, dir.path())
            .put(&handle(Slot::Signer), "nsec1secret")
            .unwrap();
        let files = FileBackend::new(dir.path());
        assert_eq!(files.get(&handle(Slot::Signer).storage_id()).unwrap(), None);
    }

    #[test]
    fn resolve_handles_raw_values_and_unknown_handles() {
        let dir = tempfile::tempdir().unwrap();
        let store = SecretStore::file_only(dir.path());
        store.put(&handle(Slot::Signer), "nsec1secret").unwrap();

        assert_eq!(
            store.resolve(&format!("keyref:{PK}")).unwrap().unwrap(),
            "nsec1secret"
        );
        // Raw credentials are not handles: callers use them verbatim.
        assert!(store.resolve("nsec1raw").is_none());
        assert!(store.resolve("bunker://pk?relay=wss://r").is_none());

        let err = store
            .resolve(&format!("keyref:{PK}:client"))
            .unwrap()
            .unwrap_err();
        assert!(err.contains("No stored secret"), "{err}");
        let err = store.resolve("keyref:garbage").unwrap().unwrap_err();
        assert!(err.contains("Invalid secret handle"), "{err}");
    }

    #[test]
    fn delete_account_removes_both_slots_everywhere() {
        let dir = tempfile::tempdir().unwrap();
        let keychain = FakeKeychain::default();
        let store = store_with(&keychain, dir.path());
        store.put(&handle(Slot::Signer), "bunker://x").unwrap();
        keychain.down.store(true, Ordering::SeqCst);
        store.put(&handle(Slot::Client), "nsec1client").unwrap();
        keychain.down.store(false, Ordering::SeqCst);

        store.delete_account(PK).unwrap();
        let fresh = store_with(&keychain, dir.path());
        for slot in Slot::ALL {
            assert_eq!(fresh.get(&handle(slot)).unwrap(), None);
        }
    }

    #[test]
    fn refuses_empty_secrets_and_handles() {
        let dir = tempfile::tempdir().unwrap();
        let store = SecretStore::file_only(dir.path());
        assert!(store.put(&handle(Slot::Signer), "  ").is_err());
        assert!(
            store
                .put(&handle(Slot::Signer), &format!("keyref:{PK}"))
                .is_err()
        );
    }
}
