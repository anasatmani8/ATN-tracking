# Kinset

> **New here? Publishing the app for the first time? Read [`docs/START-HERE.md`](docs/START-HERE.md)** — a step-by-step guide from this repository to the App Store and Google Play.

A fitness log for adults who train on their own: today's plan, fast set logging, meals, water, sleep, body metrics and a weekly review. It works fully offline with no account. Optional account sync backs data up and keeps devices in step.

"Kinset" is a working name. Display name, identifiers, colours, support email and policy URLs are configurable (see [Configuration](#configuration)).

- Expo SDK 58 · React Native 0.88 · TypeScript (strict) · Expo Router
- SQLite on device (`expo-sqlite`), auth tokens in the platform keystore (`expo-secure-store`)
- Optional Supabase Auth + Postgres for sync, with row-level security

Status, verification evidence and open items: [`docs/build-status.md`](docs/build-status.md).

## Quick start (no cloud keys needed)

```bash
npm ci
npm run web                 # browser preview at http://localhost:8081
npx expo run:android        # development build on an emulator/device (Android SDK required)
npx expo run:ios            # development build on a simulator/device (macOS + Xcode required)
```

To try the app on your own iPhone with no build and no App Store, use Expo Go: see [Test on your iPhone with Expo Go](#test-on-your-iphone-with-expo-go). A development build (`npx expo run:*` locally, or `eas build --profile development`) is only needed for the things listed in that section.

## Test on your iPhone with Expo Go

**Every time:** `npm run phone` on your laptop, then scan the QR code with the iPhone Camera app.

### What was checked in this project (2026-11-21)

- The project already uses **Expo** (SDK 58, React Native 0.88, Expo Router). No migration was needed; no screens, navigation or logic were changed.
- Every native library is part of Expo Go: SQLite, camera barcode scanning, local notifications (reminders), secure store, haptics, fonts, image, linear gradient, Reanimated/Worklets, Gesture Handler, Screens, Safe Area, SVG, AsyncStorage. All versions match the versions SDK 58 expects; two loose ranges (`react-native-svg`, `@react-native-async-storage/async-storage`) were pinned to those exact versions so a fresh install cannot drift.
- `expo-dev-client` is installed (for later development builds). With it installed, plain `npx expo start` opens a development build, not Expo Go. The `phone` scripts pass `--go` so the QR code opens in **Expo Go**.
- The iOS JavaScript bundle builds (`npx expo export --platform ios`), and `npx expo start --go` serves an iOS manifest and bundle without errors.
- `expo-doctor`: 18 of 20 checks pass; the other 2 need the Expo website, which the build machine could not reach. Run `npx expo-doctor` on your laptop once.

### One-time setup

1. **Laptop:** install Node.js 22 or newer (nodejs.org, "LTS"). Then, in this project folder:
   ```bash
   npm ci
   ```
2. **iPhone:** install **Expo Go** from the App Store (free, made by Expo).
3. Put the laptop and the iPhone on the **same Wi-Fi** network.
4. Optional, only for accounts/sync: copy `.env.example` to `.env.local` and fill in your Supabase values. Without it the app runs fully offline as a guest. Never put secret keys in `.env.local` (only `EXPO_PUBLIC_*` values, which are public by design).

### Each session

1. Start the dev server:
   ```bash
   npm run phone
   ```
   A QR code appears in the terminal.
2. On the iPhone, open the **Camera** app, point it at the QR code, and tap the **"Open in Expo Go"** banner. (You can also open Expo Go: projects you opened before are listed under "Recently opened".)
3. The first time, iOS asks Expo Go for access to devices on your **local network**: tap **Allow**. If you tapped Don't Allow, turn it on in iPhone Settings → Expo Go → Local Network.
4. The app loads (the first load takes longer; later ones are quick).

### With the AI coach chat (KI:connect)

The coach can answer questions, suggest training changes and build diet plans. For testing, it runs on your laptop and needs no account.

1. Once: copy `.env.coach.example` to `.env.coach.local` and paste your key after `KI_API_KEY=`. Git ignores that copy; never put the key in any other file.
2. Check the key: `npm run coach:check`. If it says the key is disabled, sign in at https://chat.kiconnect.nrw to reactivate it. If the model is not available, it lists the ones you can put after `KI_MODEL=`.
3. Start with `npm run phone:coach` instead of `npm run phone`, and scan the QR code. On Windows, allow Node.js on private networks if asked.
4. In the app: Today → Coach → agree → tap **Make me a diet plan** or type a question. Nothing changes until you tap **Apply**.

The laptop and phone must share a Wi-Fi network (the tunnel does not carry the coach). A published app needs the hosted version instead: `supabase/README.md`, step 5, and an AI contract that allows public use.

### Seeing changes live

- Leave `npm run phone` running. Save any file (yourself or through Claude Code) and the iPhone updates within a second or two (**Fast Refresh**), keeping the current screen where possible.
- Reload completely: press `r` in the terminal, or shake the iPhone → **Reload**. Shake also opens the developer menu.
- Errors appear as a red screen on the phone and in the terminal; fix the code and save, and it recovers.
- Do not set `CI=1` when starting: it switches off file watching and Fast Refresh.

### If the phone cannot connect

| Problem | Fix |
| --- | --- |
| "Could not connect to the server" / loads forever | Same Wi-Fi on both? Allow Local Network (step 3). Allow Node.js through the laptop firewall (Windows: "Allow on Private networks"; macOS: System Settings → Network → Firewall). Guest, office and school Wi-Fi often block devices from seeing each other: use the tunnel below. |
| Different networks, VPN, or blocked Wi-Fi | `npm run phone:tunnel`. It uses an Expo tunnel, which needs a free Expo account: run `npx expo login` once. (Older ngrok tunnel: `npx expo start --go --tunnel ngrok`.) Tunnels are slower than Wi-Fi. |
| Strange old code, bundling errors after switching branches | `npm run phone:fresh` (clears the bundler cache). |
| Expo Go says the project needs a different SDK | The Expo Go app from the App Store runs only the newest Expo SDK. If Expo has released a newer SDK than 58, either upgrade the project (a major migration: ask before doing it) or use a development build (below). |

### What Expo Go cannot show (needs a development build)

These parts of the app work, but look or behave differently in Expo Go, because Expo Go is one shared app:

- App name, icon and splash screen are Expo Go's, not Kinset's.
- Links that open the app by its own scheme (`kinset://…`) do not work; Expo Go uses `exp://` links.
- Camera and notification permission texts are Expo Go's own.
- Remote push notifications are not available in Expo Go (the app does not use them; reminders are local notifications and work).

To test exactly what will ship, make a development build: `npx eas-cli@latest build --profile development --platform ios` (needs a paid Apple Developer account and registering the iPhone), install it, then run `npx expo start --dev-client`. Fast Refresh works the same way.

Demo data: on the last onboarding step, or in Profile → "Explore with sample data". Demo data lives in its own database and never mixes with your own entries.

## Checks

| Command | What it runs |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` in strict mode |
| `npm run lint` | ESLint (Expo config, React Compiler rules) |
| `npm test` | Domain rules and SQLite repositories (Jest, `better-sqlite3`) |
| `npm run test:server` | Starts a throwaway Postgres, applies the sync migration, runs RLS / authorization / two-device sync tests |
| `npm run export:web && npm run e2e` | Builds the web bundle and runs the Playwright acceptance scenarios against it |
| `npm run check` | typecheck + lint + unit + server tests |

`test:server` needs PostgreSQL 14+ binaries (`initdb`, `postgres`) on the machine. In CI a Postgres service container is used (see `.github/workflows/ci.yml`).

The e2e suite uses Playwright's Chromium. If your environment has a preinstalled Chromium, point to it with `PW_CHROMIUM_PATH=/path/to/chromium`.

## Project layout

```
src/
  app/            Expo Router routes only (tabs, workout, nutrition, recovery, progress, settings)
  screens/        Screen-private components (set editor, portion form, progression card)
  components/     Shared UI: tokens-driven primitives, chart, exercise picker, feedback (dialogs/toasts)
  domain/         Pure rules: time zones/DST, units, workout totals, records, progression, nutrition, sleep, review
  data/           SQLite schema + migrations, write store with outbox, repositories, catalogs, export + restore, barcode provider
  sync/           Sync engine (push/pull), guest-data attach, Supabase client and transport
  state/          App provider (partitions, prefs, sync triggers), live queries, reminders, loaders
  theme/          Design tokens (colour palettes, type ramp, spacing, radii, elevation)
  i18n/           Externalized strings (English) and locale-aware formatting
supabase/
  migrations/     Postgres schema, RLS policies and sync RPCs
  functions/      delete-account Edge Function
  tests/          Local auth stub used only by the server tests
e2e/              Playwright acceptance scenarios (web build)
docs/             Architecture, status, release checklist, privacy inputs, store listing, screenshots
```

Architecture and data contracts: [`docs/architecture.md`](docs/architecture.md).

## Configuration

App name, identifiers, support email and policy links live in **`app.settings.json`** (editable on github.com; used by cloud builds). For local experiments, `.env.local` (see `.env.example`) can override the same values. Nothing in either is secret.

| Variable | Purpose |
| --- | --- |
| `APP_NAME`, `APP_SLUG`, `APP_SCHEME` | Display name, slug, deep-link scheme |
| `IOS_BUNDLE_ID`, `ANDROID_PACKAGE` | Store identifiers (preview/dev builds get `.preview` / `.dev` suffixes) |
| `SUPPORT_EMAIL`, `PRIVACY_URL`, `TERMS_URL`, `ACCOUNT_DELETION_URL` | Shown in Profile → About; required for store submission |
| `EAS_PROJECT_ID` | Set after `eas init` |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Enables accounts and sync. Leave empty for a local-only build (account UI is hidden) |
| `EXPO_PUBLIC_BARCODE_PROVIDER` | `off` (default) or `openfoodfacts` after the publisher has reviewed licence, attribution, limits and privacy |
| `APP_VARIANT` | `development`, `preview` or `production` (set by the EAS profiles) |

Brand colours and type live in `src/theme/index.ts`; the icon is rendered from `assets/brand/mark.svg` with `npm run icons`.

## Cloud sync (optional)

See [`supabase/README.md`](supabase/README.md) for creating a project, applying the migration, deploying the account-deletion function and pointing the app at it.

## Builds

EAS profiles are in `eas.json`:

| Profile | Use |
| --- | --- |
| `development` / `development-simulator` | Dev client for devices / iOS simulator |
| `preview` | Internal distribution (APK, ad-hoc iOS) for testers |
| `production` | Store builds (AAB, App Store), auto-incremented build numbers |

```bash
npx eas-cli@latest login
npx eas-cli@latest init                       # writes the project id; put it in EAS_PROJECT_ID
npx eas-cli@latest build --profile preview --platform all
npx eas-cli@latest build --profile production --platform all
npx eas-cli@latest submit --profile production --platform ios      # TestFlight
npx eas-cli@latest submit --profile production --platform android  # Play internal track (draft)
```

Signing credentials, store accounts and listing approval belong to the publisher; see [`docs/release-checklist.md`](docs/release-checklist.md). Do not submit to a store without that sign-off.

## Support and release

- Release steps, gates and the per-platform scope checklist: [`docs/release-checklist.md`](docs/release-checklist.md)
- Privacy and data-safety inputs: [`docs/privacy-and-data-safety.md`](docs/privacy-and-data-safety.md)
- Store copy and review notes: [`docs/store-listing.md`](docs/store-listing.md)
- Later integrations: [`docs/roadmap.md`](docs/roadmap.md)
