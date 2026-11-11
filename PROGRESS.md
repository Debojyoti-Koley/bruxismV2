# PROGRESS
Phase completed: 7 – Chart (verified on device)
Next phase: 8 – Polish and release build (optional)

## Files that exist (path – one-line purpose)
- app/_layout.tsx – plain Stack, no header
- app/index.tsx – ScrollView: title, "Upload recording" (DocumentPicker, .mp3/.wav check, notification permission), ProgressCard, CountChart
- src/useAnalysisJob.ts – progress state, getStatus/getPendingResults sync, alert queue (Dismiss/Save); Save calls saveResult, bumps savedVersion, then acknowledges; returns { progress, busy, start, savedVersion }
- src/db.ts – brux.db singleton, results table, saveResult (INSERT OR IGNORE, returns inserted bool, logs), getAllResults (ORDER BY rec_date, id), SavedRow type
- src/dateFromName.ts – YYYY-MM-DD from file name, else local date of analyzedAt
- src/components/ProgressCard.tsx – stage label, %, bar (indeterminate when -1), file name, note
- src/components/CountChart.tsx – react-native-svg chart (count vs date), reloads on reloadKey, tap point -> card (count, file name, date), horizontal scroll above 12 points, empty state
- modules/brux-analyzer/expo-module.config.json – platforms ["android"]
- modules/brux-analyzer/index.ts – exports module + types
- modules/brux-analyzer/src/BruxAnalyzer.types.ts – Stage, ProgressEvent, JobResult, events
- modules/brux-analyzer/src/BruxAnalyzerModule.ts – requireNativeModule('BruxAnalyzer')
- modules/brux-analyzer/android/src/main/AndroidManifest.xml – permissions + JobService declaration
- .../expo/modules/bruxanalyzer/ – BruxAnalyzerModule.kt, JobStore.kt, JobService.kt, Importer.kt, AudioDecoder.kt, Resampler.kt, Fft.kt, FeatureExtractor.kt, Detector.kt (as in Phase 6)

## Decisions or deviations from the spec
- Real count/episodes/possible in JobResult; durationSec = 16 kHz samples / 16000.
- Detector logs every candidate plus a summary (Logcat tag BruxAnalyzer).
- onComplete alerts are queued only while AppState is active; otherwise from getPendingResults on the next "active".
- If saveResult throws, the result is not acknowledged (stays pending) and is offered again.
- Chart reload: hook exposes savedVersion (counter); CountChart takes it as reloadKey.
- Temporary "[db] rows on start" log removed in Phase 7.

## Known issues / TODO
- Windows build needs LongPathsEnabled=1 and SDK ninja 1.12.1 (backup ninja.exe.bak). Project at C:\myProjects\br.
- onTimeout overrides need compileSdk 35+.
- Detector on the 7.7 h file not timed yet (optional load check).

## Last test results
- T1–T3 pass (Phase 5). T6 pass. T5 pass (Save adds point, tap shows count/file name, persists after restart).
- Phase 7: chart points, tap card and empty state work on device.
- T4, T7, T8: not yet.