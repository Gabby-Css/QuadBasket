#!/usr/bin/env bash
# Run inside the booted emulator: installs the debug APK, opens the app, switches the bot's service on,
# presses Home and checks that the process, the service and the page's timers are still alive.
# Usage: android-emulator-test.sh <app-debug.apk>
set -euo pipefail
apk="$1"
id=com.gabbycss.quadbasket
out=android-test-output
mkdir -p "$out"
shot() { adb exec-out screencap -p > "$out/$1.png"; }
page() { node scripts/android-smoke.mjs "$@"; }
fail() {
  echo "FAILED: $1"
  shot fail || true
  adb logcat -d > "$out/logcat.txt" || true
  echo "app process now: $(adb shell pidof $id | tr -d '\r' || true) (was ${pid:-none})"
  adb forward --list || true
  # A fresh test phone may restart Google Play services, and Android then closes every app that was
  # reading a font from it. That is not a fault in this app, so start over, once, and only for that.
  if [ "${QB_ATTEMPT:-1}" = 1 ] && grep -qE "Killing [0-9]+:$id/.*depends on provider com\.google\.android\.gms/" "$out/logcat.txt"; then
    echo "Play services restarted and Android closed the app with it. Trying once more in a minute."
    adb forward --remove-all || true
    sleep 60
    QB_ATTEMPT=2 exec bash "$0" "$apk"
  fi
  grep -E 'AndroidRuntime|FATAL|chromium|quadbasket|lowmemorykiller|ForegroundService|has died|Force stopping|ANR in' "$out/logcat.txt" | tail -120 || true
  exit 1
}

sleep 20 # a fresh test phone is busy for a while
adb install -r -g "$apk"
adb logcat -c
adb shell am start -W -n $id/.MainActivity
sleep 8
shot 1-open

pid="$(adb shell pidof $id | tr -d '\r')"
[ -n "$pid" ] || fail "the app is not running"
adb forward tcp:9222 "localabstract:webview_devtools_remote_$pid"
page "document.querySelector('#app')?.getAttribute('data-ready') === '1'" 60 || fail "the page did not start"
page "window.QB_SHELL?.platform === 'android' && document.title.includes('QuadBasket') && document.title" || fail "bridge or title"
# A broker account: the app reaches Exness, nothing else, and keeps the key safe.
page "$(cat scripts/broker-check.js).then((r) => (console.log(r), r.startsWith('exness:401:true patch:true other-site-refused:true secret:true:true:true public-post-refused:true ') && r))" 60 || fail "broker bridge"

# The page reports its own background choice shortly after it starts, so wait for that first.
sleep 15
page "window.QBNative.post(JSON.stringify({type:'background',on:true,text:'Smoke test'})), window.__ticks = 0, setInterval(() => window.__ticks++, 100), true" || fail "could not switch the service on"
sleep 3
# (Outputs are read into a variable first: grep -q on a live pipe can fail it under pipefail.)
foreground() { local s; s="$(adb shell dumpsys activity services $id)"; [[ "$s" == *isForeground=true* ]]; }
foreground || fail "the service is not in the foreground"

adb shell input keyevent KEYCODE_HOME
sleep 40
[ "$(adb shell pidof $id | tr -d '\r')" = "$pid" ] || fail "the process did not survive Home"
foreground || fail "the service stopped after Home"
page "window.__ticks >= 250 && window.__ticks" 1 || fail "the page's timers were slowed in the background"
shot 2-home
adb shell cmd statusbar expand-notifications; sleep 3; shot 3-notification; adb shell cmd statusbar collapse

adb shell am start -W -n $id/.MainActivity
sleep 3
shot 4-back
page "window.QBNative.post(JSON.stringify({type:'background',on:false,text:''})), true" || fail "could not switch the service off"
sleep 3
if foreground; then fail "the service did not stop"; fi

adb logcat -d > "$out/logcat.txt"
crashes="$(adb logcat -b crash -d)"
[[ "$crashes" != *"$id"* ]] || fail "crash in the log"
echo "Smoke test passed"
