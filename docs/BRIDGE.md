# How the shared screen talks to each device

The app is one web UI (`ui/`, built to `ui/dist`, relative paths, entry `index.html`). Each shell shows it full screen and gives it a small bridge.
All trading logic, storage (localStorage) and the price connection (WebSocket to `wss://api.derivws.com`) live in the UI, and so does the Exness account: the UI signs each request, the shell only carries it. Shells hold no trading logic.

## Before any UI script runs, the shell injects
`window.QB_SHELL = { platform: "android" | "ios" | "windows" | "mac" | "linux", version: "1.0.0" }`

## UI -> shell
`window.QBNative.post(jsonString)` (Android: JavascriptInterface/WebMessage object, iOS: shim over a message handler, desktop: preload). One JSON object per call:

| type | fields | what the shell does |
|---|---|---|
| `ready` | | UI has started. Send the first `state` event |
| `theme` | `dark` bool, `bar` "#rrggbb" | colour of system bars / window title bar, light or dark icons |
| `notify` | `id` string, `title`, `body` | show a notification if allowed. Same id replaces |
| `askNotify` | | ask for notification permission, answer with a `state` event |
| `background` | `on` bool, `text` string, `awake` bool, `wakeAt` number | Android: start/stop/update a foreground service whose silent ongoing notification shows `text`. While `awake` is true the CPU is kept on. While it is false the phone may sleep, and is woken at `wakeAt` (unix seconds, 0 = never) so the page can look at the market again. Desktop: when on, closing the window hides it to the tray and the bot keeps running; tray tooltip = `text`. iOS: ignored |
| `open` | `url` (https or mailto only) | open in the outside browser / mail app |
| `save` | `name`, `mime`, `text` | text file: Android share sheet via FileProvider (cache/exports), iOS share sheet, desktop save dialog |
| `copyAsset` | `path` (inside the bundled web folder), `name`, `mime` | same as `save`, but for a bundled file such as the PDF guide or the .mq5 file |
| `haptic` | `kind`: "tap" "win" "loss" | short vibration, ignored on desktop |
| `http` | `id`, `method` GET/POST/PATCH/DELETE, `url`, `headers`, `body?` | make the request and answer with an `http` event. Only https to `*.exness.com` or `*.exness-api.com`, only `EXN-*` and `Content-Type` headers, redirects never followed. Exness does not accept requests from web pages, which is why the shell does it. Also GET only (no headers needed) to `api.geckoterminal.com`, `api.dexscreener.com`, `api.rugcheck.xyz` and `lite-api.jup.ag`, the public token data the Tools tab reads |
| `secret` | `id`, `op` "set" "get" "clear", `value?` | keep one secret (the broker key) in protected storage: Android Keystore, iOS Keychain, Windows DPAPI. Answer with a `secret` event |

## shell -> UI
`window.qbEvent && window.qbEvent(obj)` with one object:

| type | fields | when |
|---|---|---|
| `state` | `notify`: "granted" "denied" "ask", `active` bool | after `ready`, after `askNotify`, when the app comes to front (`active:true`) or goes away (`active:false`) |
| `insets` | `top`,`bottom`,`left`,`right` in CSS px | Android only, whenever they change (iOS uses env(safe-area-inset-*)) |
| `http` | `id`, `status`, `body`, or `error` | the answer to an `http` call |
| `secret` | `id`, `ok` bool, `value?` | the answer to a `secret` call |

Android back button: call `window.qbBack && window.qbBack()`; if it does not return `true`, move the app to the background.

## Rules for every shell
- Only the bundled page may load. Every other navigation is refused, or opened outside if it is https/mailto.
- No cleartext traffic, no file access, no backups of app data to the cloud on Android, context isolation + sandbox + no node in the desktop window.
- Permissions: Android only INTERNET, POST_NOTIFICATIONS, FOREGROUND_SERVICE, FOREGROUND_SERVICE_SPECIAL_USE, VIBRATE, WAKE_LOCK.
