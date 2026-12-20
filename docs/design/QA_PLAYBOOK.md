# QA playbook: phases, the round loop and the gates

---

## Phase 0: audit, references and plan (no UI code)

1. **Check the tools.** `agent-browser --version`; the skills `/emil:*`, `/jury`, `/cook` are listed; the `inspo` MCP server answers `get_filters`. If one is missing, tell me which and continue with the rest.
2. **Read** the files in the master prompt (Guardrails, always 1) and refresh the PR and issue list.
3. **Ignore local design state:** add `.design/` to `.gitignore` (screenshots, references, the rounds ledger and cook state stay out of the public repo).
4. **Before screenshots** of every route in `REPO_STATE.md` section 6, with the matrix below, into `.design/shots/before/`.
5. **References R03 to R10** from `REFERENCES.md` into `.design/refs/`, plus R12 onwards for forms and uploads (inspo `search_screens`).
6. **Write `docs/design/DESIGN.md`:** the point of view, the final tokens (adjusted from `DESIGN_SYSTEM.md`), the component map, the motion budget, and a "Rules" section that `/emil:learn-taste` will extend.
7. **Open the issue** `[UI] Design system and visual overhaul` with: the audit summary (top ten problems with screenshots), the PR plan UI-0 to UI-13, the files each PR touches, which ones need the orchestrator's OK, and how the work avoids PR #59 and the Z1 release.
8. **PR UI-0** (docs only): `docs/design/` and the `.gitignore` line.
9. **Stop.** Tell me the issue link and wait for my go-ahead.

---

## Running the app for screenshots

Pick what works on this machine and say which you used.

- **A. Full local stack** (README, "Run it locally"): Postgres with PostGIS and H3, `alembic upgrade head`, the ETL, `python -m simulator.run`, `python -m simulator.erp --company <slug>` for the ERP demo data, the API, the worker, then `npm run dev`. Most complete, slowest to set up.
- **B. Frontend only, against the deployed API:** `API_URL=<the API service URL> npm run dev` in `frontend/`. Ask me for the API URL. Read only: never submit forms against live data.
- **C. Public pages only:** `/` and `/signin` on https://smartsales-web.onrender.com (the first visit after a quiet spell takes about a minute).

Sign-in for screenshots comes from environment variables (`E2E_EMAIL`, `E2E_PASSWORD`, the same names `e2e/live.spec.ts` uses). Ask me to set them. Never write a password into a file, a commit or a PR.

Screenshots for "after" come from a production build (`npm run build && npm run start`), not the dev server.

---

## Screenshot matrix

| Dimension | Values |
| --- | --- |
| Width | 360 × 800 (phone), 768 × 1024 (tablet), 1440 × 900 (desktop) |
| States | loaded, loading, empty, error; plus worst case from `/emil:break-ui` for the main component |
| Language | SR and dealer pages in Bangla and English |
| Motion | default and `reduced-motion` |

Naming: `.design/shots/<round>/<route-slug>-<width>-<state>[-bn].png`

agent-browser commands:

```bash
agent-browser open http://localhost:3000/company
agent-browser set viewport 360 800
agent-browser set media reduced-motion           # only for the reduced-motion pass
agent-browser set geo 24.8949 91.8687            # Sylhet; use a market's start point for check-in tests
agent-browser screenshot --full .design/shots/r01/company-360-loaded.png
agent-browser screenshot --annotate              # numbered labels, for the critic and for fixes
agent-browser vitals http://localhost:3000/ --json
agent-browser a11y http://localhost:3000/
agent-browser record start .design/shots/r01/sr-order-flow.webm
agent-browser record stop
agent-browser diff screenshot --baseline .design/shots/before/company-1440-loaded.png
```

Run `agent-browser skills get core` once per session for the current command reference.

---

## The round loop (adapted from the Cook Loop)

Each surface PR runs at most three rounds unless I say otherwise. Log every round in `.design/ROUNDS.md`: date, surface, what changed, scores, the weakest point, the next focus.

1. **Focus:** my feedback first, else the weakest score from the last round.
2. **Build** the change.
3. **Shoot** the matrix for the routes the PR touches.
4. **Compare** before and after side by side (`node <cook skill>/scripts/side-by-side.mjs --out .design/compare/rNN.jpg before.png after.png`, needs ffmpeg; or two screenshots next to each other).
5. **Measure** what can be measured: vitals, a11y, slop scan, bundle size of the route (`next build` output).
6. **Critique** with a fresh-context subagent that gets only the screenshots, the rubric and the critic brief below. Never the code, `DESIGN.md` or this conversation. Your own score is logged but never decides.
7. **Fix** the weakest point, then the next round.

Never report a number you did not measure. Write "not measured" instead.

### Critic brief (give this, the rubric and the screenshots to the subagent, nothing else)

> You are reviewing screenshots of a sales and operations web app used in Bangladesh by sales managers, sales representatives on cheap Android phones, dealers and factory clerks, many of whom have never used business software. For each screenshot:
>
> 1. In one sentence each, answer: What is this screen for? Is the situation good or bad? What should the user do next? If you cannot answer one of them from the screenshot alone, say so.
> 2. Score each rubric dimension from 1 to 10 and point to the exact spot in the screenshot that justifies the score.
> 3. List every instance of the banned patterns you can see (list below).
> 4. Name the three changes that would raise the lowest score the most.
>
> Be strict. A 7 is good, an 8 is excellent, a 9 is rare. Do not reward effort or intent you cannot see.

### Rubric (each 1 to 10)

| Dimension | 8 looks like |
| --- | --- |
| Clarity | All three questions answered correctly in under three seconds of looking |
| Visual craft | Even rhythm, aligned edges, calm hierarchy, nothing cramped or touching the screen edge, numbers aligned |
| Consistency | Same radius, shadow, type ramp, icon style and status language as the other surfaces |
| Phone usability | Readable without zoom at 360 px, main action reachable with a thumb, targets large enough, nothing cut off |
| Trust | Every figure has its source badge, simulated data is labelled, warnings visible, nothing invented |
| Slop | Count of banned patterns seen. Must be 0 |

**Bar for a PR:** every dimension at 8 or more by the critic, slop count 0. If a dimension is still below 8 after three rounds, say so plainly in the PR with the screenshots.

Banned patterns to give the critic: eyebrow labels in small uppercase letter-spaced text, gradient text, purple or violet gradients, glass blur panels, glowing or pulsing decorations, floating shapes, particles or sparkles, 3D-tilted cards, marquees of logos or technologies, rows of identical icon cards, decorative 01/02/03 numbering, emoji, em dashes in interface text, beige, serif display fonts that do not belong, monospace uppercase text, generic stock illustrations, fake testimonials or client logos, invented metrics, text too small to read on a phone, information shown by colour alone.

---

## Gates before every PR

Paste the results into the PR body under "Evidence".

- [ ] `npm run lint`, `npm run typecheck`, `npm test -- --coverage`, `npm run build` all pass
- [ ] `npx playwright test` for the specs that cover the touched routes (all specs for UI-1, UI-2 and UI-5)
- [ ] `bash docs/design/slop-scan.sh` clean, or each hit justified in one line
- [ ] Vitals on a production build at 360 px: LCP 2.5 s or less, CLS 0.1 or less, INP 200 ms or less (home page, sign-in, dashboard, SR home)
- [ ] `agent-browser a11y`: no serious or critical issues
- [ ] Keyboard only: every action reachable, focus always visible, Escape closes overlays
- [ ] Reduced motion: no movement, content complete
- [ ] 360 px: no sideways scroll except inside tables, nothing cut off
- [ ] `/emil:review-animations` on the diff; `/emil:fix-layout-shift` on touched routes; `/emil:break-ui` on the main component; `/emil:mobile-native` for SR and dealer pages
- [ ] Critic scores at the bar (rubric above); slop count 0
- [ ] Before and after screenshots at 360 px and 1440 px in the PR
- [ ] Third-party components listed in `docs/design/THIRD_PARTY.md` with source and licence
- [ ] No edits outside the files the PR plan named; no backend, migrations or config

Home page and sign-in only: run `/jury` on the deployed preview or a local production build and add its score card. Its scores are an estimate, not an Awwwards rating; say so.

---

## End of each session

Run `/emil:learn-taste` so every correction I made becomes a rule with its reason in `docs/design/DESIGN.md`. Then post a short update on the `[UI]` issue: PRs opened, scores, what is next.
