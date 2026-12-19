# Agent guide

Start here for the FMCG ERP upgrade.

1. Read your ticket: `gh issue view <n> --json number,title,body,labels,comments`.
2. Read `docs/plan/MASTER_PLAN.md`: section 5 (file ownership, branches, databases, definition of done) applies to every PR, and the ticket's section has the detail.
3. Requirements live in `docs/srs/SRS.md`; every PR lists the SRS IDs it delivers.

Rules that matter most:

- One ticket = one branch = one PR. Branch `lane-<x>/<ticket>-<slug>`, PR title `[<ticket>] <title>`, body starts with `Closes #<issue>`.
- Edit only the files your lane owns (plan section 5.1). Migrations are additive only, one Alembic head.
- Never commit client files (`kohinoor data/`) or `.env`. This repo is public.
- Work on your own Neon branch, never the live one. Don't merge your own PR.

Ticket F3 extends this file with the project rules, commands and the PR template.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `ikat5/Smartsales`, with native blocking links. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.
