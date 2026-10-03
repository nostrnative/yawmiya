//! OS keychain backend (macOS Keychain, Windows Credential Manager, Linux
//! Secret Service). Desktop only; mobile uses the private file backend.

use super::backend::SecretBackend;

pub struct KeychainBackend {
    service: String,
}

impl KeychainBackend {
    /// `service` namespaces the entries, normally the app identifier.
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }

    fn entry(&self, id: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(&self.service, id).map_err(|e| format!("keychain: {e}"))
    }
}

impl SecretBackend for KeychainBackend {
    fn name(&self) -> &'static str {
        "keychain"
    }

    fn get(&self, id: &str) -> Result<Option<String>, String> {
        match self.entry(id)?.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("keychain read: {e}")),
        }
    }

    fn set(&self, id: &str, secret: &str) -> Result<(), String> {
        self.entry(id)?
            .set_password(secret)
            .map_err(|e| format!("keychain write: {e}"))
    }

    fn delete(&self, id: &str) -> Result<(), String> {
        match self.entry(id)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("keychain delete: {e}")),
        }
    }
}
