# ADR-0003 — Android SDK/NDK provisioning in CI

**Status:** Accepted  
**Date:** 2026-04-30  
**Issue:** [YAW-18](/YAW/issues/YAW-18)

## Context

The `PR Artifacts` workflow runs an `apk` matrix leg on `ubuntu-latest` via Gitea act_runner. The act_runner Docker image does not include the Android SDK or NDK, causing every APK build to fail with:

```
failed to ensure Android environment: Android SDK not found.
Make sure the SDK and NDK are installed and the ANDROID_HOME and NDK_HOME environment variables are set.
```

Additionally, `build_apk.sh` hardcoded `darwin-x86_64` as the NDK toolchain host tag, so the RANLIB path was always wrong on Linux even if the NDK were present.

## Decision

**Workflow (`pr-artifacts.yml`):** Two steps are added to the `android` matrix leg, after `setup-java` and before the Rust toolchain install:

1. `android-actions/setup-android@v3` — installs the Android SDK command-line tools and sets `ANDROID_HOME`.
2. A shell step that runs `sdkmanager "ndk;27.2.12479018"` and exports `NDK_HOME=$ANDROID_HOME/ndk/27.2.12479018` into `GITHUB_ENV`.

NDK **27.2.12479018** (r27b) is pinned because it is the latest Long Term Support release and meets Tauri 2's minimum requirement of NDK r26+.

**`build_apk.sh`:** The hardcoded `darwin-x86_64` host tag is replaced with a `uname`-based detection that resolves to `linux-x86_64` on CI runners and retains `darwin-x86_64` for local macOS builds.

## Consequences

- The APK job now self-provisions its SDK/NDK on every run — no runner image changes required.
- The pinned NDK version (`27.2.12479018`) should be bumped when a newer LTS is released; search for `ndk;` in `pr-artifacts.yml` to find it.
- The third-party action `android-actions/setup-android@v3` is added. It is a community action with a stable track record and is limited to CI only.
- Desktop build legs are unaffected (all new steps are gated on `matrix.target == 'android'`).
