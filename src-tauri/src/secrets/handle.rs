//! Opaque references to account secrets.
//!
//! The webview stores `keyref:<pubkey>` (the signer credential: a private key
//! or a `bunker://` URI) and `keyref:<pubkey>:client` (the NIP-46 client key)
//! instead of the secrets themselves. Rust resolves them right before a key is
//! parsed (see [`crate::nostr::utils::set_secret_resolver`]).

use std::fmt;

pub const HANDLE_PREFIX: &str = "keyref:";
const CLIENT_SUFFIX: &str = ":client";

/// Which of an account's secrets a handle points at.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Slot {
    /// Private key or `bunker://` URI used to sign as the user.
    Signer,
    /// NIP-46 client key identifying this app to a remote signer.
    Client,
}

impl Slot {
    pub const ALL: [Slot; 2] = [Slot::Signer, Slot::Client];

    fn as_str(self) -> &'static str {
        match self {
            Slot::Signer => "signer",
            Slot::Client => "client",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Handle {
    pubkey: String,
    slot: Slot,
}

impl Handle {
    /// Build a handle for an account. `pubkey` must be 64 hex characters.
    pub fn new(pubkey: &str, slot: Slot) -> Result<Self, String> {
        let pubkey = pubkey.trim().to_ascii_lowercase();
        if pubkey.len() != 64 || !pubkey.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Secret handles need a 64-character hex public key".to_string());
        }
        Ok(Self { pubkey, slot })
    }

    /// Parse a handle. `None` means the value is not a handle at all (for
    /// example a raw key from before the migration) and should be used as is.
    pub fn parse(value: &str) -> Option<Result<Self, String>> {
        let rest = value.trim().strip_prefix(HANDLE_PREFIX)?;
        let (pubkey, slot) = match rest.strip_suffix(CLIENT_SUFFIX) {
            Some(pk) => (pk, Slot::Client),
            None => (rest, Slot::Signer),
        };
        Some(Self::new(pubkey, slot).map_err(|e| format!("Invalid secret handle: {e}")))
    }

    pub fn pubkey(&self) -> &str {
        &self.pubkey
    }

    pub fn slot(&self) -> Slot {
        self.slot
    }

    /// Stable storage key, safe to use as a file name or keychain account.
    pub fn storage_id(&self) -> String {
        format!("{}.{}", self.pubkey, self.slot.as_str())
    }
}

impl fmt::Display for Handle {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.slot {
            Slot::Signer => write!(f, "{HANDLE_PREFIX}{}", self.pubkey),
            Slot::Client => write!(f, "{HANDLE_PREFIX}{}{CLIENT_SUFFIX}", self.pubkey),
        }
    }
}

/// True when `value` is any `keyref:` string, valid or not.
pub fn is_handle(value: &str) -> bool {
    value.trim().starts_with(HANDLE_PREFIX)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PK: &str = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

    #[test]
    fn round_trips_both_slots() {
        for slot in Slot::ALL {
            let handle = Handle::new(PK, slot).unwrap();
            let parsed = Handle::parse(&handle.to_string()).unwrap().unwrap();
            assert_eq!(parsed, handle);
        }
        assert_eq!(
            Handle::new(PK, Slot::Signer).unwrap().to_string(),
            format!("keyref:{PK}")
        );
        assert_eq!(
            Handle::new(PK, Slot::Client).unwrap().to_string(),
            format!("keyref:{PK}:client")
        );
    }

    #[test]
    fn normalises_case_and_whitespace() {
        let parsed = Handle::parse(&format!("  keyref:{}  ", PK.to_uppercase()))
            .unwrap()
            .unwrap();
        assert_eq!(parsed.pubkey(), PK);
        assert_eq!(parsed.slot(), Slot::Signer);
    }

    #[test]
    fn raw_secrets_are_not_handles() {
        assert!(Handle::parse("nsec1abc").is_none());
        assert!(Handle::parse("bunker://abc?relay=wss://r").is_none());
        assert!(Handle::parse(PK).is_none());
        assert!(!is_handle("nsec1abc"));
        assert!(is_handle("keyref:nope"));
    }

    #[test]
    fn rejects_malformed_handles() {
        for bad in [
            "keyref:",
            "keyref:abc",
            "keyref:../../etc/passwd",
            &format!("keyref:{PK}:other"),
            &format!("keyref:{PK}x"),
        ] {
            let err = Handle::parse(bad).unwrap().unwrap_err();
            assert!(err.contains("Invalid secret handle"), "{bad}: {err}");
        }
    }

    #[test]
    fn storage_ids_differ_per_slot() {
        let signer = Handle::new(PK, Slot::Signer).unwrap().storage_id();
        let client = Handle::new(PK, Slot::Client).unwrap().storage_id();
        assert_eq!(signer, format!("{PK}.signer"));
        assert_ne!(signer, client);
    }
}
