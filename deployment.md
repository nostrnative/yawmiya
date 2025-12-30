# Deployment Guide

## Uploading to Zapstore

Run `zapstore publish` in a project folder containing a `zapstore.yaml` config file to publish apps to Zapstore, a permissionless Nostr-based package manager.

### Prerequisites

- **Zapstore CLI**: Download and install from [zapstore.dev/download](https://zapstore.dev/download) (MacOS arm64, Linux amd64/aarch64).
- **Whitelisting**: For publishing to `relay.zapstore.dev`, contact Zapstore via Nostr to get your pubkey whitelisted.
- **Signing Setup**: Set environment variable `SIGN_WITH` (nsec, NIP-07, or NIP-46 with `nak`). Use `.env` or inline command.

### Step 1: Create zapstore.yaml

Place `zapstore.yaml` in your project root.

**Minimal Example (GitHub Android APK):**

```yaml
repository: https://github.com/your/repo
assets:
  - .*.apk
remote_metadata:
  - github
  - playstore # Optional
```

**Full Example:**

```yaml
identifier: com.sample.app
name: Sample
summary: Sample summary
description: Just a sample APK
repository: https://github.com/sample/android
homepage: https://your.site
icon: assets/icon.png
images:
  - assets/i1.jpg
tags: freedom-tech android
license: MIT
assets:
  - output/.*.apk # Local regex
blossom_servers: # For local uploads
  - https://cdn.zapstore.dev
```

**Supported Platforms:** Android arm64-v8a, MacOS arm64, Linux amd64/aarch64.

### Step 2: Run Publish

```bash
zapstore publish
# Or with config path and overwrite:
# zapstore publish -c path/to/zapstore.yaml --overwrite-release
```

- `--overwrite-app`: Default on (updates metadata).
- `--overwrite-release`: Replaces existing releases.

### Automation

1. Generate `zapstore.yaml` from repo details.
2. Set signature: `export SIGN_WITH=nsec1...`
3. Run non-interactive: `zapstore publish --indexer-mode`
4. Verify on `wss://relay.zapstore.dev`.

---

## Uploading to F-Droid

Submit a merge request to F-Droid's `fdroiddata` GitLab repo with app metadata.

### Prerequisites

- **GitLab Account**: Fork [fdroiddata](https://gitlab.com/fdroid/fdroiddata).
- **GitHub Repo**: Tagged releases (e.g., `v1.0`), signed APKs.
- **Reproducible Builds**: Recommended.

### Step 1: Prepare App

1. **Metadata**: Add to repo root:
   - `metadata/en-US/short_description.txt`
   - `metadata/en-US/full_description.txt`
   - `metadata/en-US/icon.png` (512x512)
   - Screenshots
   - `metadata/en-US/changelogs/123.txt`
2. **Build & Sign**: Generate signed release APK.
3. **Release**: Create GitHub release with the APK.

### Step 2: Create Metadata YAML

In your forked `fdroiddata`, create a branch (e.g., `com.example.app`) and add `metadata/com.example.app.yml`:

```yaml
Categories:
  - Internet
License: MIT
SourceCode: https://github.com/your/repo
RepoType: git
Repo: https://github.com/your/repo.git
Binaries: https://github.com/your/repo/releases/download/v%v/MyApp-%v.apk

Builds:
  - versionName: '1.0'
    versionCode: 123
    commit: v1.0
    subdir: app
    sudo:
      - apt-get update
      - apt-get install -y openjdk-17-jdk-headless
    gradle: yes

AllowedAPKSigningKeys: YOUR_SHA256_KEY
AutoUpdateMode: Version
UpdateCheckMode: Tags
CurrentVersion: '1.0'
CurrentVersionCode: 123
```

Test locally with `fdroidserver` docker container.

### Step 3: Submit

1. Commit/push metadata.
2. Create RFP issue at [fdroid/rfp](https://gitlab.com/fdroid/rfp).
3. Open MR to `fdroiddata`.

### Automation

1. Generate YAML from AndroidManifest/build.gradle.
2. Validate build in Docker.
3. Auto-commit/push and create MR via GitLab API.

### Updates

Tag new GitHub releases. F-Droid auto-detects via Tags/Version mode.
