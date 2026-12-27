# Android release signing

The repository does not contain a release keystore or signing passwords. Never commit a keystore, private key, or signing password.

## Current build behavior

- Debug builds continue to use Android's debug signing and are intended for development/testing.
- Release signing is enabled only when all four environment variables are present:
  - `MEDTRACK_RELEASE_STORE_FILE`
  - `MEDTRACK_RELEASE_STORE_PASSWORD`
  - `MEDTRACK_RELEASE_KEY_ALIAS`
  - `MEDTRACK_RELEASE_KEY_PASSWORD`
- Without all four values, Gradle does not configure a release signing key. Do not distribute an unsigned release APK.

## Create and protect the permanent key

Create one Android upload/release keystore in a trusted, private environment using Android Studio's signing wizard or `keytool`. Use a strong unique password and keep an encrypted offline backup. Record the alias and passwords in a password manager. Losing this key can prevent users from receiving seamless updates if the app is distributed outside Google Play.

Do not send the keystore or passwords in chat, commit them to Git, or upload them as ordinary repository files.

## Configure GitHub Actions secrets

In the GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret**. Add:

- `MEDTRACK_RELEASE_KEYSTORE_BASE64`: base64 encoding of the keystore file.
- `MEDTRACK_RELEASE_STORE_PASSWORD`: keystore password.
- `MEDTRACK_RELEASE_KEY_ALIAS`: key alias.
- `MEDTRACK_RELEASE_KEY_PASSWORD`: key password.

The keystore secret should be created locally from the keystore file (for example, with `base64 -w 0 your-release-key.jks` on Linux/macOS). Treat the resulting text as a secret.

A workflow may decode the keystore to a temporary runner path and export that path as `MEDTRACK_RELEASE_STORE_FILE`, then run `./gradlew :app:assembleRelease`. Ensure the workflow runs only for trusted pushes and never exposes secrets to untrusted pull-request code.

## Before distributing

1. Confirm the release APK is signed with the intended permanent certificate.
2. Verify its package ID is `com.medtrackpg.app`.
3. Increase `versionCode` for every subsequent release.
4. Test install, upgrade over the previous signed version, app data preservation, permissions, and blocker behavior on a physical Android device.
5. Investigate any Play Protect warning; signing alone does not guarantee Play Protect approval.

This document describes the secure setup. It does not claim that a release APK has already been built or signed.