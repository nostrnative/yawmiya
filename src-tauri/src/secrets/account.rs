//! Account-level secret operations behind the `secrets_*` commands.

use nostr_sdk::prelude::{Keys, ToBech32, Url};
use serde::{Deserialize, Serialize};

use super::handle::{Handle, Slot};
use super::store::SecretStore;
use super::verify::{self, VerifiedCredential};
use crate::nostr::bunker;
use crate::nostr::utils::parse_public_key;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SignerType {
    Local,
    Bunker,
}

/// What the webview keeps for an account: handles and non-secret metadata.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredAccount {
    pub pubkey: String,
    pub signer_ref: String,
    pub client_ref: Option<String>,
    pub signer_type: SignerType,
    /// Remote signer URI without its one-time `secret`, for display.
    pub remote_signer_uri: Option<String>,
}

/// Verify a login credential (see [`super::verify`]) and move it, with the
/// optional NIP-46 client key, into the store. Returns the handles to keep.
///
/// For a local key the public key is derived from it; a `pubkey` that does
/// not match is refused. A bunker needs `pubkey` and its client key, and is
/// only stored once its remote signer confirms it signs for that pubkey.
pub async fn store_account(
    store: &SecretStore,
    signer: &str,
    client_secret: Option<&str>,
    pubkey: Option<&str>,
) -> Result<StoredAccount, String> {
    let verified = verify::verify_credential(signer, client_secret, pubkey).await?;
    persist_account(store, verified)
}

/// Write a verified credential. Only a [`VerifiedCredential`] can replace an
/// account's stored signer, so switching an account between a local key and
/// a remote signer always requires the same proof of ownership as a login.
pub fn persist_account(
    store: &SecretStore,
    verified: VerifiedCredential,
) -> Result<StoredAccount, String> {
    let signer_handle = Handle::new(&verified.pubkey, Slot::Signer)?;
    let client_handle = Handle::new(&verified.pubkey, Slot::Client)?;
    store.put(&signer_handle, &verified.signer)?;
    let client_ref = match verified.client.as_deref() {
        Some(client) => {
            store.put(&client_handle, client)?;
            Some(client_handle.to_string())
        }
        None => {
            // A stale client key from an earlier login is no longer needed.
            let _ = store.delete(&client_handle);
            None
        }
    };
    Ok(StoredAccount {
        pubkey: verified.pubkey,
        signer_ref: signer_handle.to_string(),
        client_ref,
        signer_type: verified.signer_type,
        remote_signer_uri: verified.remote_signer_uri,
    })
}

/// Strip the one-time `secret` query parameter from a bunker URI.
pub fn redact_bunker_uri(uri: &str) -> String {
    let Ok(mut url) = Url::parse(uri.trim()) else {
        return String::new();
    };
    let kept: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(k, _)| k != "secret")
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    if kept.is_empty() {
        url.set_query(None);
    } else {
        url.query_pairs_mut().clear().extend_pairs(kept);
    }
    url.to_string()
}

/// Create a fresh local-key account without the key ever leaving Rust.
pub fn generate_account(store: &SecretStore) -> Result<StoredAccount, String> {
    let nsec = Keys::generate()
        .secret_key()
        .to_bech32()
        .map_err(|e| e.to_string())?;
    persist_account(store, verify::verify_local(&nsec, None, None)?)
}

/// Return a local account's private key as `nsec1…` (for backup / export).
pub fn reveal_nsec(store: &SecretStore, pubkey: &str) -> Result<String, String> {
    let handle = Handle::new(&parse_public_key(pubkey)?.to_hex(), Slot::Signer)?;
    let secret = store
        .get(&handle)?
        .ok_or("No private key is stored for this account")?;
    if bunker::is_remote_signer(&secret) {
        return Err(
            "This account uses a remote signer; its private key is not on this device".to_string(),
        );
    }
    Keys::parse(&secret)
        .map_err(|e| format!("Stored key is invalid: {e}"))?
        .secret_key()
        .to_bech32()
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, SecretStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = SecretStore::file_only(dir.path());
        (dir, store)
    }

    fn bunker_uri(remote: &Keys) -> String {
        format!(
            "bunker://{}?relay=wss%3A%2F%2Frelay.example&secret=onetime",
            remote.public_key().to_hex()
        )
    }

    /// Verify a bunker whose (stubbed) remote signer reports `owner`.
    async fn bunker_owned_by(
        uri: &str,
        client: &str,
        claimed: &str,
        owner: &str,
    ) -> Result<VerifiedCredential, String> {
        let owner = owner.to_string();
        verify::verify_credential_with(
            uri,
            Some(client),
            Some(claimed),
            |_, _| async move { Ok(owner) },
        )
        .await
    }

    #[tokio::test]
    async fn stores_local_key_and_derives_pubkey() {
        let (_dir, store) = store();
        let keys = Keys::generate();
        let nsec = keys.secret_key().to_bech32().unwrap();
        let acct = store_account(&store, &format!(" {nsec}\n"), None, None)
            .await
            .unwrap();
        let pk = keys.public_key().to_hex();
        assert_eq!(acct.pubkey, pk);
        assert_eq!(acct.signer_ref, format!("keyref:{pk}"));
        assert_eq!(acct.client_ref, None);
        assert_eq!(acct.signer_type, SignerType::Local);
        assert_eq!(store.resolve(&acct.signer_ref).unwrap().unwrap(), nsec);
        assert_eq!(reveal_nsec(&store, &pk).unwrap(), nsec);
    }

    #[tokio::test]
    async fn hex_keys_are_revealed_as_nsec() {
        let (_dir, store) = store();
        let keys = Keys::generate();
        let acct = store_account(&store, &keys.secret_key().to_secret_hex(), None, None)
            .await
            .unwrap();
        assert_eq!(
            reveal_nsec(&store, &acct.pubkey).unwrap(),
            keys.secret_key().to_bech32().unwrap()
        );
    }

    #[tokio::test]
    async fn refuses_key_for_another_pubkey() {
        let (_dir, store) = store();
        let nsec = Keys::generate().secret_key().to_bech32().unwrap();
        let other = Keys::generate().public_key().to_hex();
        let err = store_account(&store, &nsec, None, Some(&other))
            .await
            .unwrap_err();
        assert!(err.contains("does not belong"), "{err}");
    }

    #[tokio::test]
    async fn stores_verified_bunker_and_client_key() {
        let (_dir, store) = store();
        let user = Keys::generate().public_key().to_hex();
        let client = Keys::generate().secret_key().to_bech32().unwrap();
        let uri = bunker_uri(&Keys::generate());
        let verified = bunker_owned_by(&uri, &client, &user, &user).await.unwrap();
        let acct = persist_account(&store, verified).unwrap();
        assert_eq!(acct.signer_type, SignerType::Bunker);
        assert_eq!(acct.client_ref, Some(format!("keyref:{user}:client")));
        let shown = acct.remote_signer_uri.unwrap();
        assert!(!shown.contains("secret"), "{shown}");
        assert!(shown.contains("relay="), "{shown}");
        assert_eq!(store.resolve(&acct.signer_ref).unwrap().unwrap(), uri);
        assert_eq!(
            store
                .resolve(acct.client_ref.as_deref().unwrap())
                .unwrap()
                .unwrap(),
            client
        );
        let err = reveal_nsec(&store, &user).unwrap_err();
        assert!(err.contains("remote signer"), "{err}");
    }

    #[tokio::test]
    async fn a_foreign_bunker_cannot_replace_a_local_key() {
        let (_dir, store) = store();
        let victim = Keys::generate();
        let victim_nsec = victim.secret_key().to_bech32().unwrap();
        let pk = victim.public_key().to_hex();
        store_account(&store, &victim_nsec, None, None)
            .await
            .unwrap();

        let attacker = Keys::generate().public_key().to_hex();
        let client = Keys::generate().secret_key().to_bech32().unwrap();
        let uri = bunker_uri(&Keys::generate());
        let err = bunker_owned_by(&uri, &client, &pk, &attacker)
            .await
            .unwrap_err();
        assert!(err.contains("nothing was stored"), "{err}");

        // The real key is untouched and no client key was written.
        assert_eq!(reveal_nsec(&store, &pk).unwrap(), victim_nsec);
        let client_handle = Handle::new(&pk, Slot::Client).unwrap();
        assert_eq!(store.get(&client_handle).unwrap(), None);
    }

    #[tokio::test]
    async fn switching_signer_type_with_proof_is_allowed() {
        let (_dir, store) = store();
        let user = Keys::generate();
        let pk = user.public_key().to_hex();
        let nsec = user.secret_key().to_bech32().unwrap();
        store_account(&store, &nsec, None, None).await.unwrap();
        let client = Keys::generate().secret_key().to_bech32().unwrap();
        let uri = bunker_uri(&Keys::generate());
        let verified = bunker_owned_by(&uri, &client, &pk, &pk).await.unwrap();
        let acct = persist_account(&store, verified).unwrap();
        assert_eq!(acct.signer_type, SignerType::Bunker);
        assert_eq!(store.resolve(&acct.signer_ref).unwrap().unwrap(), uri);
    }

    #[tokio::test]
    async fn storing_is_idempotent_and_drops_stale_client_key() {
        let (_dir, store) = store();
        let keys = Keys::generate();
        let nsec = keys.secret_key().to_bech32().unwrap();
        let client = Keys::generate().secret_key().to_bech32().unwrap();
        let first = store_account(&store, &nsec, Some(&client), None)
            .await
            .unwrap();
        let again = store_account(&store, &nsec, None, None).await.unwrap();
        assert_eq!(first.signer_ref, again.signer_ref);
        let client_handle = Handle::new(&again.pubkey, Slot::Client).unwrap();
        assert_eq!(store.get(&client_handle).unwrap(), None);
    }

    #[test]
    fn generated_accounts_are_stored() {
        let (_dir, store) = store();
        let acct = generate_account(&store).unwrap();
        let nsec = reveal_nsec(&store, &acct.pubkey).unwrap();
        assert_eq!(
            Keys::parse(&nsec).unwrap().public_key().to_hex(),
            acct.pubkey
        );
    }

    #[test]
    fn redacts_only_the_secret() {
        assert_eq!(
            redact_bunker_uri("bunker://abc?relay=wss%3A%2F%2Fr.example&secret=s3"),
            "bunker://abc?relay=wss%3A%2F%2Fr.example"
        );
        assert_eq!(redact_bunker_uri("bunker://abc?secret=s3"), "bunker://abc");
        assert_eq!(redact_bunker_uri("not a url"), "");
    }
}
