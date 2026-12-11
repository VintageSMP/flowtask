# FlowTask

A premium, offline-first productivity app for Android and iOS: tasks, a smart planner, calendar, analytics and sync.

**Stack:** Expo SDK 58 · React Native 0.88 · TypeScript · Expo Router · Zustand · Supabase · react-native-svg · Reanimated

## Features

| Area | What it does |
| --- | --- |
| Dashboard | Greeting, today's tasks, completion ring, streak, upcoming deadlines, quick add |
| Tasks | Create / edit / delete / duplicate / undo, priorities, due dates, projects, subtasks, recurring tasks (daily, weekly on chosen days, monthly), reminders, estimated duration, search and filters, swipe actions |
| Smart Planner | Orders tasks by urgency (deadline, priority, duration), fits them into your working hours on a 5-minute grid, never moves tasks you timed yourself, avoids conflicts, flags deadline risk, suggests new slots for missed tasks, one-tap undo |
| Calendar | Day, week and month views with scheduled tasks and deadlines |
| Focus timer | Tap play on any task to count down its estimated time (pause, +5 min, stop). A floating bar keeps it visible on every tab, and the phone rings when time is up, even if the app is closed. Local to the device |
| Insights | Daily / weekly / monthly stats, completion rate, trends, interactive charts |
| Notifications | Task reminders, deadline alerts, optional daily plan (capped at 60 pending, soonest first) |
| Settings | Account, light / dark / system theme, accent colour, working hours, notification preferences, CSV export, account deletion |
| Offline + sync | Everything works offline. With Supabase configured and a signed-in user, data syncs in the background (last-write-wins, soft-delete tombstones) |

### Free vs Pro

| | Free | Pro |
| --- | --- | --- |
| Tasks | Unlimited | Unlimited |
| Projects | 3 | Unlimited |
| Planner | Basic (3 working days) | Advanced: 14 working days, buffers, deadline protection |
| Analytics | 30 days | 90 days plus breakdowns, hours and insights |
| Themes | Violet accent | Premium accents |

Pricing planned: €3.99 / month or €29.99 / year.

**Promo codes.** The Pro screen has a "Have a promo code?" field. A valid code unlocks Pro on that device; valid codes are stored only as salted, iterated hashes in `src/features/billing/promo.ts`, so no code is readable in the source or the app. Add one with `node scripts/make-promo-hash.js "<code>"` and paste the printed entry into `PROMO_CODES`. After 5 wrong tries the field locks for 5 minutes. This check runs on the device like every other Pro gate here, so treat it as a convenience unlock, not tamper-proof licensing.

**Purchases are not implemented.** Billing sits behind the `BillingProvider` interface in `src/features/billing/entitlements.ts`. The default provider reports "not configured", and the paywall says so. No fake purchase flow exists.

## Quick start

```bash
npm install
cp .env.example .env      # optional: without Supabase the app runs fully offline, as a guest
npx expo start            # press a / i, or scan the QR code with a development build
```

Run the checks:

```bash
npm run typecheck
npm test
npm run lint
```

## Keeping your data

- **Updating the app** keeps everything. All builds are signed with the same key and package name, so Android installs them over the old version.
- **Uninstalling** makes Android delete an app's private storage, so the data has to live somewhere else. Settings -> Backup -> **Automatic backup**: pick a folder once (for example Documents). FlowTask then keeps `FlowTask-backup.json` there, rewriting it a few seconds after every change and whenever the app goes to the background. Every save is read back and verified. An empty app never overwrites an existing backup.
- **After reinstalling**: tap **Reinstalled? Restore your data** on the Dashboard (or Settings -> Backup -> Restore from backup file) and pick the file. Choosing the same folder for automatic backup again also restores it first. Restoring merges: the newer edit of each task wins and nothing local is deleted.
- Signing in with Supabase configured also syncs your data to your account.
- Pro unlocked by a promo code is stored on the device, so enter the code again after a reinstall.

## Supabase setup

1. Create a project at supabase.com.
2. In the SQL editor, run `supabase/schema.sql`. It creates the tables, Row Level Security owner policies, a server-side clock trigger, a stale-write guard and the `delete_my_account()` function (required by the App Store).
3. Under Authentication, enable Email. Password reset sends Supabase's standard reset email, which opens your project's Site URL (Authentication → URL Configuration). The app has no in-app "choose new password" screen yet, so point the Site URL at a small page that handles the reset, or add that screen before launch.
4. Copy the project URL and the **anon** key (Settings → API) into `.env`:

   ```
   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=...
   ```

Never put the `service_role` key in the app. Only the anon key is bundled, and RLS protects the data. Sessions are stored in the platform secure store.

## Building

You need an Expo account (free). The sandbox this app was developed in has no Android SDK and cannot reach Google's build hosts, so **no APK was built there**. EAS builds in the cloud instead:

```bash
npx eas-cli@latest login
npx eas-cli@latest build:configure          # first time only: links the project
npx eas-cli@latest build -p android --profile preview      # installable .apk
npx eas-cli@latest build -p android --profile production   # .aab for Google Play
npx eas-cli@latest build -p ios --profile production       # needs an Apple Developer account (99 USD/yr)
```

Set the public env vars for cloud builds with `eas env:create` (or the Expo dashboard). `.env` is not uploaded.

## Adding RevenueCat

1. Create the products (monthly €3.99, yearly €29.99) in App Store Connect and Google Play Console, and an entitlement named `pro` in RevenueCat.
2. `npx expo install react-native-purchases` and use a development build (it has native code).
3. Implement `BillingProvider` with the RevenueCat SDK, using `EXPO_PUBLIC_REVENUECAT_IOS_KEY` / `..._ANDROID_KEY`, and replace the `billing` export at the bottom of `src/features/billing/entitlements.ts` (it currently equals `notConfiguredBilling`).
4. Verify entitlements server-side before trusting them for anything beyond UI gating.

`EXPO_PUBLIC_DEV_FORCE_PRO=true` unlocks Pro UI for local testing and is ignored outside `__DEV__`.

## Store checklist

- Privacy policy and terms URLs (`EXPO_PUBLIC_PRIVACY_URL`, `EXPO_PUBLIC_TERMS_URL`). Both stores require them.
- Account deletion is in Settings and works through `delete_my_account()`. Apple requires this.
- Data-safety / privacy-nutrition answers: the app stores email and task content in Supabase; no tracking or ads.
- Replace the generated icon and splash in `assets/images/` if you have final branding (`node scripts/generate-assets.js` regenerates the placeholders).
- Bundle ID / package is `com.flowtask.app`. Change it in `app.json` before the first store upload if you want a different one.

## Architecture

```
src/app/           Expo Router screens (auth, tabs, task editor, settings, paywall)
src/components/    UI kit, charts, forms, TaskRow
src/features/      Pure, unit-tested logic: scheduler, recurrence, stats, sync, notifications, export, billing
src/store/         Zustand stores (tasks, settings, auth) with persistence
src/lib/           Dates, storage, env, supabase client, helpers
src/theme/         Palette, accents, light/dark
supabase/          schema.sql
__tests__/         Jest suites
```

Domain logic lives in pure functions so it can be tested without a device. Sync is a pull (keyset cursor) then push of dirty records, and guest data is adopted on first sign-in.

## What has and has not been tested

Tested:

- Typecheck, ESLint (0 errors) and 207 unit tests across 15 suites: planner (including seeded property tests), recurrence, stats, sync against an in-memory fake server, store persistence, notification plan, CSV export, calendar layout, validation.
- `supabase/schema.sql` executed against a real Postgres engine (PGlite) with its RLS and triggers exercised.
- Metro/Hermes bundles for Android and iOS, and a web export.
- An end-to-end UI run of the web build in headless Chromium: quick add, complete, edit, validation, search, planning, calendar views, analytics gating, settings, theme switch, and persistence across a reload. Dark and light screenshots were reviewed.

Not tested (needs credentials or hardware):

- A real Android or iOS device or emulator. Native-only behaviour (OS notification delivery, native date pickers, haptics, secure store, blur) is covered only by unit tests of its pure logic.
- A live Supabase project. Sync, auth and account deletion are verified against a fake remote and the SQL engine, not the hosted service.
- Store builds and purchases.
- Writing to and reading from the chosen backup folder on a real Android phone. The file logic is unit-tested against an in-memory fake (including damaged files, non-truncating writes and a backup folder that already holds data), but the Android folder permission and file access themselves have only been checked against the library's source code.
