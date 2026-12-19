# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues in `ikat5/Smartsales`. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Blocking

Tickets use GitHub's **native issue dependencies**. Add an edge with
`gh api --method POST repos/ikat5/Smartsales/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`,
where `<blocker-db-id>` is the blocker's database id (`gh api repos/ikat5/Smartsales/issues/<n> --jq .id`).
Every ticket body also repeats its blockers in a `Blocked by` section, because `gh issue view` does not show
dependencies. A ticket is unblocked when every blocker is closed.

## ERP upgrade labels

- `lane:A` factory and data, `lane:B` trade, `lane:C` field force, `foundation`, `release`.
- `priority:must`, `priority:should`.
- Owners per lane: see `docs/plan/MASTER_PLAN.md` section 9.
