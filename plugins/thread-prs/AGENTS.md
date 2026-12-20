# Thread pull requests

Any number of GitHub pull requests per bb thread: linked by hand or found in the thread's text, judged as the
thread's own ("ours") or only "mentioned", and polled on GitHub in batches. See PLUGIN_OVERVIEW.md.

## Where it lives

- Hunor's fork `kovacshuni/bb`, branch `hunors-left-sidebar` (shared with the sidebar plugin), merged into the fork's
  `main`. Installed as a path plugin from this folder; after a change: `bb plugin reload thread-prs`.
  Commit messages are one plain sentence, no Jira key.
- A separate domain from the sidebar's attention: the sidebar may read this plugin's published `pullRequests` RPC
  (keyed by thread id, tag `thread:<id>`), never its tables.

## Structure

- `domain/`: `PullRequestRef`/`PrKey`, `PullRequestLink` (source manual|detected, role ours|mentioned|unsure,
  decidedBy rule|ai|manual, dismissedAt), `PullRequestStatus`, detection (`detect.ts`), linking rules, standing and
  summary. No bb, GitHub or Claude imports; unit tested (`domain.test.ts`, run with `pnpm exec vitest run`).
- `server/`: tables `pull_requests`, `thread_pull_requests`, `scan_cursors` (migrations are append-only); the thread
  reader over bb's stored events (`item/completed`, `client/turn/requested`); the `gh api graphql` adapter (25 PRs
  per request); the Claude judge; `ThreadPrsService`, which events, RPC, CLI and the poller all go through.
- `app.tsx`: one section for the context card and the Info tab (hidden when a thread has no PRs) and the thread
  menu item "Pull requests ▸ Find in this thread / Link from clipboard".

## Decisions

- Detection is a plain pattern match (full URL, API URL, `owner/repo#n`, `#n` when the repo is clear); GitHub
  checks every candidate. A PR in the output of the thread's own `gh pr create` is "ours" by rule.
- Everything else is judged by Claude like ~/chilipiper/my-pr-dashboard's Jira triage: `claude-sonnet-5-5`,
  JSON-schema structured output validated with zod, `fallbacks: "default"`, base URL pinned, credentials from
  `ant auth login`. The judge also gets the thread's existing PRs (role and state). Manual decisions always win and
  are never re-judged; dismissed PRs are never re-added.
- No timed retries: the Refresh button and the menu item re-check on demand.

## How Hunor wants it built

- Domain first; smallest version that does what was asked.
- Calm UI: color only in the PR state icon (green open, purple merged, grey otherwise), muted text, no red or
  yellow, no line counts, no empty sections. Modeled on Claude desktop's "Changes" list.
