# MedTrack PG – Android / Acode implementation guide

This package is a targeted repair of the existing Bolt.new project. It keeps the React + TypeScript + Vite application and the existing IndexedDB database (`medtrack-pg`). It does not replace the app with a new project.

## 1. What was changed

### Reliability and data safety
- IndexedDB schema upgrade is additive: database version 2 → 3 adds `activeFocus` and `rewards` stores without deleting existing stores.
- Backup export includes study records, documents, generated material, alarms, active focus state and rewards. Authentication tokens/API keys are blanked in backup files.
- The Settings restore action merges records by their IDs; it does not clear current data.
- The internal replace-import path now clears and restores all stores in one IndexedDB transaction. It is not exposed as the ordinary Settings restore button.
- Full data wipe clears all stores.
- Database load errors display an error/reload screen instead of an endless loading screen.

### Study tracker and planning
- More reliable lecture/task completion and revision records.
- Completing a manual lecture block updates corresponding lecture records; existing unfinished lectures in that subject/chapter are reused first.
- Revision tasks are created at the configured intervals (default: 1, 3, 7, 15 and 30 days).
- Search and subject-level lecture tracking are available.
- Dashboard includes weekly study-time chart, subject progress and MCQ attempts/accuracy.
- CSV report export is available. Printable/PDF report export is not implemented in this patch.

### Focus, rewards and alarms
- Focus state is saved locally with a stable session ID.
- A long period without a heartbeat is treated as an interrupted session; it cannot earn a reward.
- Reward threshold and break duration are configurable in Settings. The example defaults can be set to 60 minutes → 25 minutes.
- Strict mode hides the in-app pause button. It cannot lock Android, block other apps, or prevent Android from killing Chrome.
- Alarms poll while the app is running and can use notifications/sound where supported. Android may suspend a background PWA; use the Android Clock app for critical alarms.

### AI and documents
- Local AI supports either an OpenAI-compatible API (`/v1/models` and `/v1/chat/completions`) or Ollama (`/api/tags` and `/api/chat`). The app does not guess a server URL, port or model name.
- AI connection status and a connection test are provided.
- General topic generation and document-based generation are supported for MCQs, flashcards, summaries, explanations, clinical questions and viva.
- PDF.js extracts text from text-based PDFs. TXT, Markdown and CSV are supported as text sources.
- Documents are processed locally and split into smaller chunks. The app limits imports to 50 MB and up to 500 pages/records.
- Source-only is an instruction sent to the model, not a guarantee that the model cannot add outside facts. Verify medical outputs and page references.
- Online AI requires a separate explicit confirmation for each request. Online API keys are kept in page memory and are not saved to IndexedDB. Do not send notes to an online provider unless you explicitly approve that request.
- Flashcards can be created manually, reviewed with basic intervals and exported/imported as Anki-compatible CSV.

## 2. Files changed

The modified/new files are:

- `src/App.tsx`
- `src/index.css`
- `src/lib/ai-config.js`
- `src/lib/ai.js`
- `src/lib/alarm.js`
- `src/lib/csv.ts` (new)
- `src/lib/db.ts`
- `src/lib/pdf.ts`
- `src/lib/scheduler.ts`
- `src/lib/store.tsx`
- `src/lib/types.ts`
- `src/pages/AIStudy.tsx`
- `src/pages/Alarms.tsx`
- `src/pages/Dashboard.tsx`
- `src/pages/Focus.tsx`
- `src/pages/Lectures.tsx`
- `src/pages/MySchedule.tsx`
- `src/pages/Settings.tsx`
- `public/manifest.webmanifest`
- `public/sw.js`
- `README-ANDROID-ACODE.md` (this guide)

Other original project files, assets, package manifest and lockfile are retained.

## 3. Before replacing the current Bolt-hosted app

1. Open the current/original MedTrack app.
2. Go to **Settings → Backup / Export** and download a JSON backup.
3. Keep that JSON file and the original ZIP in a separate folder.
4. Do not clear Chrome site data, delete the IndexedDB database, or uninstall/clear app storage until you have verified the backup.

**Important:** IndexedDB is isolated by website origin. The existing Bolt URL and a local address such as `http://127.0.0.1:4173` have separate databases. To move data from Bolt to the local copy, export the backup from Bolt and import it in the local copy. Do not expect the records to appear automatically across origins.

## 4. Run the app on the Android tablet

Acode is suitable for opening/editing files. It does not replace the Node.js build tool. Use Termux to install project dependencies and run Vite. No Python is needed.

### Step 1 – Install Termux

Install Termux from its official GitHub release or F-Droid source. Avoid mixing Termux packages from different signing sources. Termux is only the build terminal; MedTrack itself remains a web app.

### Step 2 – Extract the ZIP

1. Download `MedTrackPG-Patched-Source.zip` to the tablet's **Download** folder.
2. Extract it using the Android file manager or an unzip app.
3. Open the extracted `project` folder in Acode to browse or edit the source.

The package includes the project folder, `package.json` and `package-lock.json`. It intentionally does not include `node_modules`; those dependencies must be installed once on the tablet.

### Step 3 – Prepare Termux

Open Termux and run:

```bash
pkg update -y && pkg upgrade -y
pkg install nodejs-lts unzip -y
termux-setup-storage
node -v
npm -v
```

Vite 7 requires Node.js **20.19+ or 22.12+**. If `node -v` is below that, update the Termux Node.js package before continuing.

### Step 4 – Install dependencies

Example path if the extracted folder is `Download/MedTrackPG-Patched/project`:

```bash
cd ~/storage/shared/Download/MedTrackPG-Patched/project
npm ci --no-audit --no-fund
```

If your extraction folder has a different name, change only that path. The command must be run inside the folder containing `package.json`.

If installation fails, check internet access, run `pkg update -y`, confirm the Node version, then retry `npm ci --no-audit --no-fund`. Do not delete `package-lock.json` to work around the error.

### Step 5 – Check and build

```bash
npm run typecheck
npm run build
```

Both commands should finish without errors before normal use. `typecheck` validates TypeScript types; `build` creates the production PWA in `dist/`.

### Step 6 – Preview the production PWA

```bash
npm run preview -- --host 127.0.0.1 --port 4173
```

Keep Termux open while using the preview server. In Chrome on the same tablet, open:

```text
http://127.0.0.1:4173
```

Do not use an Acode `file://` preview for final testing: service workers and offline caching require a suitable web origin. The project registers its service worker in production mode, so use the **build + preview** commands above rather than only `npm run dev` when testing offline/PWA behavior.

### Step 7 – Install the PWA

In Chrome, open the local MedTrack address, tap **⋮ → Install app** (or **Add to Home screen**, depending on Chrome's menu), and complete installation. Chrome's Android web-app installation flow is documented in its help pages: https://support.google.com/chrome/answer/9658361.

This creates an installable PWA shortcut, not a native APK. The local preview server must remain available for first load and updates; a static HTTPS host can be used later for easier updates, but it does not share IndexedDB with the localhost copy.

## 5. Qwen / LM Player connection – read before configuring

The exact Android runtime matters. The official LM Playground app by Andriy Druk documents on-device Qwen inference and document Q&A, but its current public Play Store listing and upstream README do **not** document a local HTTP API endpoint, port or OpenAI-compatible server. Therefore, this project does not hardcode a presumed LM Player URL.

A separate GitHub repository/version maintained under a different account documents an optional Local API Server and OpenAI-compatible routes (`GET /v1/models`, `POST /v1/chat/completions`). That documentation is not proof that the official Play Store build installed on this tablet has the feature. Do not assume port `8080` or sideload an unfamiliar APK just to make the connection work.

### Test your installed runtime

1. Open your installed LM Player / LM Playground app.
2. Load the Qwen model you already downloaded.
3. Look in its settings for an explicit item named **Local API Server**, **Local Server** or similar.
4. If there is no such server setting or documented API address, MedTrack cannot directly call that app from JavaScript. You can still use the runtime's own document Q&A and copy/paste the result into MedTrack, or use a different local runtime that explicitly exposes an API.
5. If your installed app does expose an API, copy the exact base URL and any bearer token from that app. Do not guess the address or port.
6. For the first connection test, open MedTrack from the local preview address (`http://127.0.0.1:4173`) rather than the Bolt-hosted HTTPS URL. A browser may block an HTTPS page from calling an HTTP LAN endpoint as mixed content; CORS and local-network permissions can still apply.
7. In MedTrack, open **AI Study → AI Settings**. Choose **OpenAI-compatible** or **Ollama**, paste the copied base URL, enter the exact model ID reported by the server and token if required, save, then press **Test connection**.
8. If the test fails, check the runtime server is running, the model is loaded, both apps are on the same Wi-Fi where required, and the runtime permits browser CORS/local-network requests. A server that only binds to Wi-Fi IPv4 may not be reachable through `localhost`.

The online provider is optional. Its key is not persisted, and every online generation request asks for confirmation. Do not enter an API key into an untrusted local server.

## 6. Document limitations

- PDF extraction works on PDFs that contain selectable text. Scanned/image-only PDFs need OCR; OCR is not included in this version.
- PDF, TXT, Markdown and CSV are supported. DOCX and other office formats are not currently included.
- Imported documents are stored locally in IndexedDB and can consume browser storage. Remove documents you no longer need and keep a separate backup of generated study records.
- Source-only mode asks the AI to stay within the source. It cannot technically guarantee that the model will not hallucinate or use its pretraining. Check page references and verify clinical facts against your standard books/guidelines.

## 7. Android alarm and background limitations

A PWA cannot obtain Android's native exact-alarm privileges or force itself to remain alive. If Android suspends Chrome, kills the tab, the tablet enters aggressive battery saving, or the local preview server stops, in-app timers and alarm polling can be delayed or interrupted. Notification permission is required; sound may also depend on browser/device state. Keep the app visible during a focus timer where possible and use Android Clock for important alarms.

Strict Focus mode only hides the pause button in MedTrack. It cannot block YouTube/Instagram, prevent switching apps, or prevent power-off/task-kill. The timer is an accountability aid, not a device-level lock.

## 8. Test checklist (TEST → EXPECTED RESULT → IF IT FAILS)

### Test 1 – Database persistence
- **Test:** Add an Anatomy subject/lecture, close the PWA, reopen it from the same installed origin.
- **Expected:** The record remains.
- **If it fails:** Confirm you opened the same URL/origin and did not clear Chrome site data. Check Chrome site storage permissions. Restore the most recent JSON backup if needed.

### Test 2 – Lecture progress
- **Test:** Add 10 lectures to one subject and mark 5 completed.
- **Expected:** That subject shows 50% completion.
- **If it fails:** Check that the 5 lectures are actually marked `Completed`, not `In progress`, and refresh the app.

### Test 3 – Daily planner to lecture tracker
- **Test:** Create a lecture task for a subject/chapter with a count of 2; mark it complete.
- **Expected:** Two matching unfinished lectures are completed, or placeholders are created if no matching lecture rows exist. Dashboard lecture totals update.
- **If it fails:** Check that task type is Lecture and a subject is selected. A manually planned count is not a substitute for precise lecture titles unless you first add them in Lecture Tracker.

### Test 4 – Focus timer
- **Test:** Select the smallest available preset (25 minutes) and start a session. Keep the app open until it finishes.
- **Expected:** The countdown reaches zero and one focus session is recorded.
- **If it fails:** Reopen Focus and check whether a stale session was conservatively marked interrupted. Check browser storage and repeat with Chrome kept visible.

### Test 5 – Break reward
- **Test:** In Settings, set the reward threshold to 15 minutes and break duration to 5 minutes. Complete 15 minutes of uninterrupted focus using the timer.
- **Expected:** One available 5-minute reward appears. Using it starts a break timer; completing that timer marks the reward used.
- **If it fails:** Confirm the focus session finished normally rather than being interrupted. The reward is timer-based and cannot verify that studying actually occurred.

### Test 6 – Alarm and notification
- **Test:** Open Alarms, allow notifications, create a one-time alarm 2–3 minutes ahead, and keep MedTrack open.
- **Expected:** In-app alert, sound and notification appear (subject to browser/device support).
- **If it fails:** Check Chrome site notification permission, tablet media volume, battery restrictions and whether the PWA stayed open. Do not expect reliable ringing after the app is killed; use Android Clock as backup.

### Test 7 – Revision scheduling
- **Test:** Mark a lecture completed.
- **Expected:** Revision tasks are created using configured intervals (default 1, 3, 7, 15 and 30 days).
- **If it fails:** Check Settings revision interval data, then inspect future dates in Schedule. Re-marking a completed lecture should not duplicate existing stages.

### Test 8 – Qwen connection
- **Test:** Configure the exact local API base URL/model supplied by the runtime, then tap Test Connection.
- **Expected:** Connected status and available model IDs.
- **If it fails:** The installed official LM Playground build may not expose an HTTP API. Do not invent a port. Confirm a Local API server exists, server is started, CORS/local-network access is allowed, the same Wi-Fi is connected, and the exact API mode is selected.

### Test 9 – General MCQs
- **Test:** With no source selected, enter `acute appendicitis`, choose MCQs, request 5 and generate.
- **Expected:** Five questions with four options, one correct answer and explanations.
- **If it fails:** Test the model connection first, verify model ID, reduce the count and try a smaller prompt. Model output must be clinically checked.

### Test 10 – PDF question generation
- **Test:** Upload a selectable-text MBBS PDF; choose it as source; request 5 MCQs in source-only mode.
- **Expected:** Five questions with extracted document page references.
- **If it fails:** Select text in the PDF viewer to determine whether it has a text layer. Scanned-only PDFs are not OCR-processed. Try a smaller PDF or TXT export.

### Test 11 – Flashcard / Anki round trip
- **Test:** Create one flashcard, export CSV, then import that CSV.
- **Expected:** The CSV contains Front and Back columns and is read back as cards. Mark a card Again/Know it and inspect its next review date.
- **If it fails:** Check the CSV delimiter/quoting and ensure the first row uses the Front and Back headings.

### Test 12 – Reports
- **Test:** Complete some lectures, log focus sessions, and attempt generated MCQs. Download the dashboard report CSV and focus-hours CSV.
- **Expected:** Reports contain dates, study minutes, lecture progress and MCQ accuracy where attempts exist.
- **If it fails:** Confirm sessions are completed and MCQ answers are submitted in the app; unattempted MCQs do not count as attempts.

### Test 13 – Offline tracking
- **Test:** After one successful production build and first load, disable internet and reopen MedTrack from the installed PWA while the local origin remains available/cached.
- **Expected:** Dashboard, lectures, schedule, saved flashcards and reports continue working from IndexedDB/cache.
- **If it fails:** Confirm the production build was used (not Vite dev mode), service worker registered, and app shell cached on first load. AI still requires its local API; local Wi-Fi may be required by the runtime server.

### Test 14 – Backup and restore
- **Test:** Settings → Backup / Export. Save JSON, then import it in a test profile or after verifying the backup.
- **Expected:** Data is merged by record ID and the app reloads with restored records. Current records are not cleared by the normal restore button.
- **If it fails:** Verify the file is a MedTrack JSON backup with `version: 1`; do not use Android's Clear Storage as a substitute for restore.

### Test 15 – PWA installation
- **Test:** Open the production preview URL in Chrome and choose Install app / Add to Home screen.
- **Expected:** MedTrack appears in the launcher and opens in standalone display.
- **If it fails:** Use the production preview URL (not `file://` or Vite dev mode), verify manifest/icons were served, and reload Chrome.

## 9. What is not verified / not included

- The web TypeScript check and production build complete successfully. Lint completes with two warnings; the production build also reports a large-chunk warning and a duplicate PDF.js chunking warning. Capacitor sync succeeds, but an Android Gradle build was not verified here because only Java 27 is installed and no Android SDK is available.
- No browser/Android device was available here for runtime IndexedDB, timer, notification, PDF or PWA interaction tests. The checklist above is how to verify these on the tablet.
- The official LM Playground public app documentation does not currently establish a local HTTP API for the installed version. Direct Qwen integration is conditional on a compatible API endpoint being exposed by the actual runtime.
- This package prepares an installable PWA, not a signed native APK. A native APK would require an additional Capacitor/TWA or Android Studio packaging and signing stage.

## 10. Android-native App Blocker (Capacitor build)

The project now includes an optional Android-native App Usage Monitor and App Blocker, built with Capacitor and Kotlin. Key facts:

- Web/PWA behavior is unchanged: in a browser the app cannot monitor or block anything, and the new App Blocker page shows an honest "needs Android app" notice.
- Native enforcement uses an AccessibilityService and Room/SQLite (all on-device). Usage statistics come from UsageStatsManager under a user-granted usage-access permission.
- All records stay on the device. No cloud API, account, or payment is involved.

### Building the Android APK

The Android build uses Capacitor 9 and requires Node.js 24 or newer for Capacitor CLI, JDK 21, and Android SDK Platform 36. From the repository root, build and sync the web app before invoking Gradle; `cap sync` generates native Gradle support files and copies the current web assets:

```bash
npm ci
npm run build
npx cap sync android
./android/gradlew -p android :app:assembleDebug
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. For a signed release, open the project in Android Studio and use **Build > Generate Signed Bundle / APK**. The Android Gradle build was not verified in the current environment: its only installed Java runtime is 27 (unsupported by this Gradle/Groovy version), and no Android SDK is installed.

### Requires physical-device testing (NOT verified)

Until these pass on a real device, treat the feature as unverified:

1. Usage access permission flow opens Android settings and the toggle is detected.
2. Accessibility service can be enabled and its status reflects truthfully in the app.
3. Restricting an app actually shows the blocking screen when that app opens.
4. Focus-mode blocking, schedules, daily limits, temporary allowance and emergency override behave as intended.
5. Blocking still works after device reboot and after MedTrack is killed.
6. Revoking a permission mid-use is reflected honestly in the app UI.
7. Daily usage limits trigger correctly after the set number of minutes.

The app intentionally reports permission/enforcement status truthfully rather than claiming blocking is active when it is not.
