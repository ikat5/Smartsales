Read and follow AGENTS.md before doing anything in this repo.

@AGENTS.md

## The Android redesign (branch `salesgate-android`)

When the owner says continue, read MASTER_PROMPT.md section 2 and follow it.

- Working files: `docs/salesgate/` (`features.json`, `PROGRESS.md`, `DECISIONS.md`, `AUDIT.md`). Design: `design/screens/`, exact sizes in `design/html/`.
- One Android app (`mobile/android`, Kotlin) shows the website's pages `/sr`, `/dealer` and `/shop`. New screens therefore need a deployment, not a new APK.
- Checks: `TEST_DATABASE_URL=<throwaway database on this computer> scripts/check.sh`, or `scripts/check.sh quick`. Pictures at 360×800: `scripts/screens.sh bn dark`.
- The `.env` file points at the live database. Never migrate, seed or test there.

Rules that always hold:
1. Extend, never rebuild. Do not delete, rename or replace a working function, table or API.
2. Database changes only add things.
3. Money, stock and route history is never edited or deleted. A correction is a new entry.
4. The server decides: visit status, stock, prices, credit, routes, permissions.
5. A step is done only when its checks pass, its screenshots were compared, and it is committed.
6. Never claim something works without evidence.
7. No fake data in the product.
8. Never commit secrets. Never release without the owner's yes.
9. Do not weaken, skip or delete a check to make a step pass.
10. No colour or size written in a screen: use the classes of `frontend/src/app/app.css` and the parts in `frontend/src/components/app/`. `appLook.test.ts` checks this.
