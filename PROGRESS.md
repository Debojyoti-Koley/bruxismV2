# PROGRESS
Phase completed: S11a – Supabase email-code sign-in (S9 backup, S10a chart labels, S10b autosave also done)
Next phase: S11b (sync results to Supabase), unless S0 still needs confirming

## Files that exist (path – one-line purpose)
- app/_layout.tsx – does NOT exist (expo-router uses its default layout; account.tsx hides its own header with Stack.Screen)
- app/index.tsx – ScrollView: header row (title + top-right "Sign in" or signed-in email, opens /account), "Upload recording", "Autosave results" checkbox (disabled while busy/picking, hint "Can't change during analysis"), ProgressCard, CountChart (reloadKey = savedVersion + importVersion), Backup section (Share backup, Export CSV, Import backup)
- app/account.tsx – Account screen: own Back button; signed out = email field, "Send code", code field, "Sign in"; signed in = email + "Sign out"
- src/supabase.ts – createClient with expo-sqlite localStorage, persistSession, autoRefreshToken, AppState start/stop auto-refresh; exports supabase, supabaseConfigured; warns if .env values are missing
- src/auth.ts – sendCode (signInWithOtp), verifyCode (verifyOtp type 'email'), signOut (falls back to local scope), useSession hook
- src/useAnalysisJob.ts – progress, getStatus/getPendingResults sync, alert queue; reads `autosave` per result: on = save + toast + acknowledge (falls back to Dismiss/Save alert if save throws), error = always alert; returns { progress, busy, start, savedVersion, autosave, setAutosave }
- src/db.ts – brux.db singleton, migration via PRAGMA user_version (now 2: results, settings), getSetting/setSetting, saveResult, getAllResults, deleteResult, importRows, SavedRow/BackupRow
- src/backup.ts – shareBackup, shareCsv, parseBackup (strict), importBackup, NOT_BACKUP_MESSAGE
- src/dateFromName.ts – YYYY-MM-DD from file name, else local date of analyzedAt
- src/components/ProgressCard.tsx – stage label, %, bar, file name, note
- src/components/CountChart.tsx – SVG chart, one evenly spaced slot per distinct date, vertical date labels (year on first and where it changes), same-day points spread, scrolls when wide; tap = details card, long-press = confirm delete
- modules/brux-analyzer/ – local Kotlin module (manifest, types, JobService, JobStore, Importer, AudioDecoder, Resampler, Fft, FeatureExtractor, Detector, BruxAnalyzerModule)
- .env – EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (must stay out of git)

## Decisions or deviations from the spec
- Real count/episodes/possible in JobResult; durationSec = 16 kHz samples / 16000. Detector logs candidates (Logcat tag BruxAnalyzer).
- onComplete alerts queue only while AppState is active; otherwise from getPendingResults on next "active". If save throws, the result is not acknowledged and is offered again.
- Backup: { app: "brux-counter", format: 1, exportedAt, rows }; invalid row rejects the file. CSV is export only. Import never updates/deletes. No "save to folder" (no SDK 58 pickDirectoryAsync docs).
- S10a deviation: chart dates are evenly spaced (not proportional to calendar time) so every date gets a vertical label; no 56 px skipping.
- S10b: settings key `autosave` ('1'/'0', default '0'), read from the DB when each result is handled.
- S11a: sign-in only. Email OTP code (shouldCreateUser true); code field accepts 6–10 digits. Session stored via expo-sqlite localStorage. Home screen shows email or "Sign in" top right.
- S11a Supabase setup: project brux-count; `results` table with RLS (own select/insert/update, soft delete via `deleted`, updated_at trigger) already created. Free plan only allows editing email templates after custom SMTP is set up; Gmail SMTP (smtp.gmail.com, 465, app password) is used for now. Confirm signup and Magic link templates both contain {{ .Token }}.
- .env variable names must be exactly EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY; values are baked in at build time, so changing .env needs `gradlew clean` and a rebuild.
- expo-file-system and expo-sharing added; @supabase/supabase-js and react-native-url-polyfill added in S11a. `expo install --fix` NOT run on purpose (expo stays 58.0.x); expo-doctor reports 15 minor/patch version mismatches, ignored until after S11.
- Never uninstall the app (keeps brux.db); install with `adb install -r`.

## Known issues / TODO
- NOTHING IS SYNCED YET: results exist only in each phone's SQLite database. A second phone shows an empty chart after sign-in. Workaround until S11b: Share backup on the old phone, Import backup on the new one.
- S11b to do: upload all existing local rows on first sign-in (this backs up old data), upload on each save, sync deletes, pull and merge on a second phone. Needs src/db.ts, src/useAnalysisJob.ts (and src/backup.ts for import) to be changed.
- Supabase free projects pause after about a week of inactivity; use Restore project if sign-in suddenly fails.
- Gmail SMTP is for own use only; switch to a dedicated sender (e.g. Brevo or Resend) for S12/S13.
- Windows build needs LongPathsEnabled=1 and SDK ninja 1.12.1. Project at C:\myProjects\br. onTimeout overrides need compileSdk 35+.
- S0: S25 (Android 16) InvalidForegroundServiceTypeException; startForeground with FOREGROUND_SERVICE_TYPE_MANIFEST was in progress. NOT confirmed as verified.
- Gap between recordings is no longer visible on the chart x axis, only in labels.
- Release APK still signed with the Expo debug keystore (changes in S13).
- Detector on the 7.7 h file not timed yet (optional).
- Plan: S11 cloud sync (own use), then S12/S13 for production accounts and Play Store.

## Last test results
- T1–T8 pass on release build; Save, delete, backup export/import work.
- S10a: all dates labelled, no overlap, points tappable. S10b: autosave checks pass on release build.
- S11a: email code sign-in works on the release build and on a second phone. Still to confirm: session survives a force-close, Sign out keeps local data, user listed in Supabase Authentication → Users.