# Freedomscan / 自由掃描 for Android

A document scanner in which every feature is free and nearly everything runs on the phone: it finds and
flattens the page, cleans it, reads its text, names and files it, turns it into PDF, Word, Excel or
PowerPoint, and keeps plain files where you choose. No account, no ads, no analytics. License: AGPL-3.0-only.

What works and what is missing: [status](https://github.com/dp0304/freedomscan/blob/main/docs/status.md).

Built with Expo SDK 58, React Native 0.88, TypeScript and expo-router. The shared libraries come from
[dp0304/freedomscan](https://github.com/dp0304/freedomscan), included here as the git submodule
`freedomscan/`; this repository is the pnpm workspace root and those packages are workspace members.

The iOS app is the same codebase in its own repository,
[freedomscan-ios](https://github.com/dp0304/freedomscan-ios). The two share their first commits, so a fix can
move across with cherry-pick:

```sh
git remote add ios https://github.com/dp0304/freedomscan-ios.git
git fetch ios
git cherry-pick <commit>
```

## Setup

Node ≥ 24, pnpm 12, JDK 17 and the Android SDK (platform 37).

```sh
git clone --recurse-submodules https://github.com/dp0304/freedomscan-android.git
cd freedomscan-android
pnpm install
pnpm models      # 125 MB, not in git; 31 MB of it, the networks that read text, go into the app
pnpm engine      # builds assets/engine from engine/src
```

Cloned without `--recurse-submodules`? Run `git submodule update --init` first.

## Run

```sh
pnpm android                            # expo run:android
EXPO_PUBLIC_REGION=cn pnpm android      # China edition (consent first, its own storage and AI choices)
```

`EXPO_PUBLIC_REGION` is `intl-us` (default) or `cn`. Expo Go lacks the native modules. A development build
installs next to a released app as `app.freedomscan.dev`, with its own data (`plugins/with-dev-app.js`).

**`pnpm engine` has to run again** after every change in `engine/` or in a package the engine uses, before
the app is reloaded or bundled. Gradle does not notice when nothing but `assets/` has changed and packs the old files:
`./gradlew :app:createBundleReleaseJsAndAssets --rerun assembleRelease`.

Checks, none of which needs a phone:

```sh
pnpm typecheck   # app, engine and tests
pnpm test        # vitest in Node, SQLite included
pnpm build       # engine and Hermes bundle (dist/)
node engine/test/closed.mjs [--webkit]   # tries every way out of the engine's pages: all have to be refused
```

What `modules/fs-entry` shows to other apps and when `modules/fs-remind` rings has tests in Kotlin:
`./gradlew :fs-entry:testDebugUnitTest :fs-remind:testDebugUnitTest` in `android/`.

`freedomscan://dev/seed`, `dev/bench`, `dev/camera`, `dev/stage`, `dev/inference` and `dev/docs` are screens for
trying parts of the app on their own. They exist in development builds, and in release builds made with
`EXPO_PUBLIC_DEV_TOOLS=1`.

## How it is built

React Native draws the screens, keeps the library and gives orders. Heavy work is done elsewhere:

| | |
| --- | --- |
| **Engine** (`engine/`) | A hidden WebView with worker threads. Pixels, PDF, Office files, templates, layout of read text, formulas and translation run there, because Hermes interprets such loops 6 to 13 times slower and would hold up the screen. The app calls `engine.call("task", params, { lane, signal, onProgress })`; files go in and out as files. Tasks are listed in `engine/src/registry.ts`, parts are loaded when they are first needed. All pages in a WebView are closed to the network (`engine/page.mjs`): no file that is opened in them can load or send anything. |
| **`modules/fs-camera`** | CameraX and a page finder in C++: live outline, hints, automatic shots, bar codes. |
| **`modules/fs-inference`** | ONNX Runtime for the networks that read text, find faces and tell handwriting from print. |
| **`modules/fs-share`** | ZIP files, folders of the phone, and the small web server behind 「傳到電腦」. |
| **`modules/fs-entry`** | Ways into the app from outside: the menu on its icon, the Quick Settings tile, the widget for the home screen (scan, ID card, text, codes), and the library in the file picker of other apps. That last one is off while the app lock is on. |
| **`modules/fs-place`** | Where the phone is, for stamps, evidence photos and codes with a place: from Android itself, not from Google's closed library, which `expo-location` would bring (it is left out of this app). Which answer to believe is decided in `src/lib/pictures/position.ts`. |
| **`modules/fs-remind`** | Reminders: alarms of Android itself. `expo-notifications` is left out of this app, because it brings Google's push service. What was missed while the phone was off comes when it is switched on. |

Everything that uses the network goes through one door, `src/native/net.ts`. In basic mode (China edition, privacy
policy declined) it is shut: `src/lib/network.ts`. A test looks for other ways (`test/network.test.ts`).

The page editor is a canvas in a WebView of its own (`packages/studio`, `src/native/stage.tsx`), so that what one
sees and what is written into the PDF are drawn by the same code.

| Path | What |
| --- | --- |
| `app/` | Routes. `(tabs)`: Home, Documents, Scan, Toolbox, Me. `camera`, `review`, `crop`: a scan from photo to document. `document/[id]`: the viewer. `doc/[id]/*`: one tool, one document. `tools/*`: tools with a start of their own. `me/*`: settings, data cards, filing rules, backup, AI accounts. `news`, `requests`: what a server of one's own has to tell and to ask. |
| `src/lib/` | Plain TypeScript without React Native, unit-tested: library, page states and versions, capture pipeline, list of all tools (`tools.ts`), settings, filing rules, sync bridge, texts in English, 繁體中文 and 简体中文. |
| `src/native/` | The phone: engine client, documents (`docs.ts` is the API every screen uses), models, text recognition, sync, sharing. |
| `src/state/`, `src/ui/` | Hooks and components. Pictures and icons come from `@freedomscan/ui/art`. `column.tsx` keeps text and buttons readable on tablets and unfolded phones, in both directions. |
| `assets/models/` | Small networks that are part of the app. Larger ones are downloaded when a tool first needs them, after asking (`src/native/models.ts`). |
| `plugins/` | What `expo prebuild` changes in the native project, a file each, with the reason at its top: the development app, files from other apps, servers at home without a certificate, hardware that is useful but not needed, and Google's ML Kit taken out. |
| `assets/licences.bin` | What Me › Privacy › Open-source licences shows. `node scripts/licences.mjs` writes it after a build; run it when dependencies change. |

### Documents

Ordinary files: `Documents/<Freedomscan|自由掃描|自由扫描>/<folder>/<name>.pdf`, with details inside the PDF (XMP and
`document.json`). `.freedomscan/` next to them holds page pictures, page states, versions and trash. Edits never
touch the original photo, and earlier versions can be brought back: the first one and the last 20. The index
(`freedomscan-library.db`) can be rebuilt from the files. Android's own cloud backup is switched off for all of it.

A scan, an edit or a form that was not finished is kept when Android closes the app, and is offered again
(`src/lib/unfinished.ts`, `src/lib/edit-note.ts`).

### Names and folders

`@freedomscan/core` tells what a paper is, names it and says where it belongs. Filing rules of the user's own go
first (`src/lib/rules.ts`): each paper is filed once, when it was read, and never out of a folder somebody
chose by hand. After three moves of the same sort the app offers a rule. Papers in Korean, Cyrillic, Greek, Arabic,
Hindi or Thai letters need a reader of their own, 8 to 13 MB each, downloaded after asking
(`src/native/script-models.ts`).

### Forms

`doc/[id]/fill` finds the blanks of a scan, a photo or a PDF (engine task on `@freedomscan/ocr/blanks`) and fills
them in from a card of 我 → 我的資料卡. Rules, places on the page and the state of a form are shared with the web:
`@freedomscan/core`, `…/core/cards`, `…/core/sheet`, `@freedomscan/studio/forms`. Cards are kept apart from
the library (`src/native/card-store.ts`): not in the PDFs, not in the files beside them, not in a sync.

### Sync

WebDAV (NAS, Nextcloud, 堅果雲), S3-compatible storage and a Freedomscan server of one's own, which is signed in to
with a code. The device stays the default; nothing is sent before a place was connected. `src/lib/sync/bridge.ts`
queues every change of a document, hands it to `SyncEngine` of `@freedomscan/sync` and brings in what changed
elsewhere, file by file while a pass runs. When both sides changed, both are kept. Credentials live in the Android
keystore.

Reminders and the mistake book go along, because they are part of the documents. The filing rules go along as well
(`src/native/rules-server.ts`). Data cards, drafts and settings stay on the phone.

With a server the app does a little more (`src/native/server-desk.ts`): it shows the server's news and what a connected
AI wants to change, with the pages, and sends the answer; it tells the server the time zone and the language; and it reads
papers that arrived there by link as photos, because the server itself can't. Nothing is pushed to the phone: it asks
when it comes to the front and after each sync.

### AI

Tools that need a large model use the user's own key straight from the phone (Claude, OpenAI, Gemini, OpenRouter,
DeepSeek, 通義, 智譜, Kimi, 豆包, SiliconFlow), a model on the user's own computer (Ollama, LM Studio) or any
OpenAI-compatible address, or hand the page to an AI app that is installed. Without any of these, the offline part of a
tool still works. Sensitive documents are never sent without a question.

## What is not there yet

- Tested on the emulator only. Camera, speed and memory on real phones are unknown.
- Google Drive, OneDrive, Dropbox, Baidu and Aliyun need client IDs of their own; they are hidden until then.
- Sync has run against our own server and a small WebDAV server on the same computer, and against simulated ones. No NAS,
  Nextcloud, 堅果雲 or S3 service was tried.
- The AI tools have run against a pretend service only.
- No sync while the app is closed, so the news of a server come when the app is opened.
- Links for others (share a document, ask somebody for papers), packets and the settings of a family are in the web app
  only.

## Shared packages

`freedomscan/` is pinned to one commit. Change shared code in its own repository, push it, then move the pin:

```sh
git submodule update --remote freedomscan
pnpm install && pnpm engine
pnpm typecheck && pnpm test
git commit -am "Update freedomscan"
```
