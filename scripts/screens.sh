#!/bin/bash
# Screenshots of the three apps at 360×800 with sample answers instead of the server.
# Start the website first (cd frontend && npm run build && npm run start). Usage: scripts/screens.sh [en|bn] [light|dark] [page,page]
# The owner's laptop is too small for an Android emulator, so these are taken in Chromium at the size of the phone.
cd "$(dirname "$0")/.." || exit 1
export OUT="$PWD/docs/salesgate/screens"; mkdir -p "$OUT/shots"
for app in sr dl sh net home wf; do node "scripts/screens/$app.mjs" "${1:-bn}" "${2:-light}" $3 || exit 1; done
echo "$OUT/shots"
