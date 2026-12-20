# STATE history archive

Superseded snapshots moved out of `STATE.md` during wrap-ups.

## 2026-12-20 (end of orchestrator ERP session, commit `6bd2808` / PR `#66`)

- **Phase:** Every ERP ticket except Z1 (#31) merged and closed (F1–F4, A1–A8, B1–B8, C1–C6). `main` Alembic head was 0007. Z1's code half merged (#65); live steps pending. Local review DB `ss-pg` (port 55432): `main` had 914 passed, 28 failed + 1 error (no ETL data). Render API served new routes, live Neon DB migration unverified.
- **Running:** Nothing. Stale git stash `WIP F2` noted.
- **Open (then):** Live Neon not migrated (0006, 0007) — *resolved by 2026-12-21 check: live Neon is now at 0008*; CI secrets (`NEON_API_KEY`, `NEON_PROJECT_ID`); Neon dev branches; advisor confirmations; stock-in-cartons sheet (Q14); recording L95/L113–L125/L215–L217 (Q15).
