# Duck Quack Simulator mobile apps

The existing GitHub Pages site remains the web version. Capacitor packages the same frontend for Android and iOS; both versions continue to use the existing Cloudflare Worker and D1 database.

## App identity

- Display name: Duck Quack Simulator
- Android application ID / iOS bundle ID: `com.rainbowlord16.duckquack`
- Capacitor: 9.1.0

## Requirements

- Node.js 24+ (required by Capacitor 9)
- Android builds: Android Studio and Android SDK
- iOS builds: macOS and Xcode 27+; use the current Capacitor 9 iOS project workflow

## Prepare and create native projects

Run these commands from the repository root:

```bash
npm install
npm run build:mobile
npx cap add android
npx cap add ios
npx cap sync
```

The `www/` folder is generated from the existing game. It includes the main page, PWA files, and the two browser API bridge modules. It does not copy the Cloudflare Worker or database into the app.

## Open native projects

```bash
npx cap open android
npx cap open ios
```

Build and test from Android Studio or Xcode. For Android command-line testing:

```bash
cd android
./gradlew assembleDebug
```

The debug APK is for testing, not Play Store release. A signed Android App Bundle (AAB) must be created with a private release signing key before publishing.

## Automated Android test build

The GitHub Actions workflow `.github/workflows/android-app.yml` creates an Android debug APK on relevant pushes to `main`. Open [Build Android app](https://github.com/Rainbowlord16/Duck_Quack_rainbow/actions/workflows/android-app.yml), open the latest successful run, and download the `duck-quack-android-debug` artifact. Extract the ZIP to get the APK. These are debug builds for testing, not Play Store releases. Debug signing keys on hosted runners are ephemeral, so a later APK may not install over an earlier one. For seamless in-place upgrades, configure a persistent private release keystore in GitHub Actions secrets and build a signed release APK.

## Backend and player data

The mobile app calls the same production Cloudflare Worker configured in `backend/recovery-bridge.js`. Do not create a second database or embed Worker secrets in the app. Never store player recovery codes or session tokens in source control.

## Current limitations

- The game still needs an internet connection for account identity, server-verified economy, chat, leaderboard, gifts and other Cloudflare-backed features.
- The service worker provides an app-shell fallback, not full offline gameplay.
- App Store and Play Store release assets, privacy disclosures, signing credentials, store listings and final device testing are still required.
