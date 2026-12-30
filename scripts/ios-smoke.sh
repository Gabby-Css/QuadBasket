#!/usr/bin/env bash
# Installs the Debug build in a simulator, opens it, takes screenshots and checks what the page reports.
# Usage: ios-smoke.sh <QuadBasket.app> <output folder>
set -euo pipefail
app="$1"; out="$2"
id=com.gabbycss.quadbasket
mkdir -p "$out"

device="$(xcrun simctl list devices available -j | python3 -c '
import json, sys, re
best = None
for runtime, items in json.load(sys.stdin)["devices"].items():
    m = re.search(r"SimRuntime\.iOS-([0-9-]+)$", runtime)
    if not m: continue
    version = tuple(int(x) for x in m.group(1).split("-"))
    for item in items:
        if item["name"].startswith("iPhone") and (best is None or version > best[0]):
            best = (version, item["udid"])
print(best[1])
')"
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
SIMCTL_CHILD_QB_SMOKE=1 SIMCTL_CHILD_QB_CHECK="$(cat "$(dirname "$0")/broker-check.js")" xcrun simctl launch "$device" "$id"

data="$(xcrun simctl get_app_container "$device" "$id" data)"
for _ in $(seq 1 30); do
  sleep 3
  [ -f "$data/Documents/smoke.txt" ] && break
done
xcrun simctl io "$device" screenshot "$out/iphone.png"
report="$(cat "$data/Documents/smoke.txt" 2>/dev/null || echo none)"
echo "Page reported: $report"
cp ~/Library/Logs/DiagnosticReports/QuadBasket* "$out/" 2>/dev/null || true
case "$report" in
  *"1|ios|"*QuadBasket*"|exness:401:true patch:true other-site-refused:true secret:true:true:true public-post-refused:true "*) echo "Smoke test passed" ;;
  *) echo "Smoke test failed"; exit 1 ;;
esac
