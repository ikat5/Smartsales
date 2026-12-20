#!/usr/bin/env bash
# Slop scan: lists the visual and copy patterns banned in docs/design/SALESGATE.md section 10 and docs/design/PROMPT.md.
# Usage, from the repo root:  bash docs/design/slop-scan.sh [frontend/src]
# Exit code 1 when anything is found, so it can run in CI or before a PR.
# A hit is a question, not always a bug: fix it, or keep it and say why in the PR.

set -u
SRC="${1:-frontend/src}"
FOUND=0

check() {
  local title="$1" pattern="$2"
  local hits
  hits=$(grep -rnE --include='*.tsx' --include='*.ts' --include='*.css' -- "$pattern" "$SRC" 2>/dev/null | grep -v '\.test\.ts' | grep -v 'slop-ok:' || true)
  if [ -n "$hits" ]; then
    FOUND=1
    printf '\n## %s\n' "$title"
    printf '%s\n' "$hits" | cut -c1-180 | head -20
    local n
    n=$(printf '%s\n' "$hits" | wc -l)
    [ "$n" -gt 20 ] && printf '... and %s more\n' "$((n - 20))"
  fi
}

# Same as check, with Perl regex in a UTF-8 locale (for Unicode ranges).
check_p() {
  local title="$1" pattern="$2"
  local hits
  hits=$(LC_ALL=C.UTF-8 grep -rnP --include='*.tsx' --include='*.ts' -- "$pattern" "$SRC" 2>/dev/null | grep -v '\.test\.ts' | grep -v 'slop-ok:' || true)
  if [ -n "$hits" ]; then
    FOUND=1
    printf '\n## %s\n' "$title"
    printf '%s\n' "$hits" | cut -c1-180 | head -20
  fi
}

check "Eyebrow labels: small uppercase letter-spaced text" 'uppercase[^"]*tracking-|tracking-[a-z0-9.\[\]]+[^"]*uppercase'
check "Text smaller than 12px" 'text-\[(9|10|11)px\]|fontSize="?(8|9|10|11)"?'
check "Gradient text" 'bg-clip-text|background-clip: ?text|text-gradient'
check "Purple or violet gradients" '(from|via|to)-(purple|violet|fuchsia)-[0-9]|linear-gradient\([^)]*(#a78bfa|#8b5cf6|#7c3aed|#c084fc|violet|purple)'
check "transition: all" 'transition-all|transition: ?all'
check "Scale from zero" 'scale\(0\)|scale-0'
check "Infinite decorative loops (float, glow, marquee, pulse, ping, bounce)" 'animation: ?[a-z-]+ [^;]*infinite|animate-(ping|bounce|pulse|spin-slow)|\.float|glow-ring|marquee'
check "Reveal-on-scroll on everything" 'data-reveal|IntersectionObserver'
check "3D tilt on hover" 'rotateX\(var|rotateY\(var|perspective\('
check "Ungated hover transforms (wrap in @media (hover: hover) and (pointer: fine))" 'hover:-?translate|hover:scale|hover:rotate'
check "Em dashes in user-facing text" '—'
check_p "Emoji and dingbat symbols in UI text (use the Icon set)" '[\x{1F300}-\x{1FAFF}\x{2600}-\x{27BF}\x{2B50}]'
check "Glassmorphism" 'backdrop-blur-(md|lg|xl|2xl|3xl)'
check "Placeholder copy" 'lorem|ipsum|Unlock the power|Revolutioni[sz]e|Seamless(ly)?|Supercharge|Elevate your|game-?chang'
check "Native browser dialogs" 'window\.(alert|confirm|prompt)\('
check "Inputs below 16px on phones (iOS zooms the page)" 'inputCls *= *"[^"]*text-sm'
check "Arbitrary colour classes (use tokens)" '(bg|text|border|ring|fill|stroke)-\[#'
check "Tailwind slate-900 hex (#0f172a)" '#0f172a'
check "Pure black canvas" 'bg-black\b|#000000'
check "Heavy shadows" 'shadow-(lg|xl|2xl)\b'
check "Pink, indigo or cyan gradients" '(from|via|to)-(pink|rose|indigo|cyan|fuchsia)-[0-9]'

if [ "$FOUND" = 0 ]; then
  echo "Slop scan: clean."
else
  printf '\nSlop scan: patterns found. Fix them or justify each one in the PR.\n'
fi
exit "$FOUND"
