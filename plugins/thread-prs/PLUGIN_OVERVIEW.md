The GitHub pull requests that belong to each thread, not limited to one per environment.

## What you get

- A **Pull requests** section in each thread's Info tab: the thread's own PRs with where each stands (red: needs you, yellow: waiting on others, grey: done), the ones it only mentions folded below, and a field to link one by hand.
- PRs are found by themselves when a thread finishes a turn: full URLs, API URLs, `owner/repo#n`, and `#n` when the repo is clear. Each is checked with GitHub; non-PRs are dropped.
- "Ours" or "mentioned": a PR the thread opened (`gh pr create` output) is ours by rule; the rest is judged by Claude from GitHub's facts and the text around each mention. Override either way; a dismissed PR is never re-added.
- Own open PRs are polled in batched GitHub GraphQL requests: every 30 s while checks run, every 5 min otherwise, never once merged or closed.

## How it is built

- `domain/`: the model (`PullRequestRef`, `PullRequestLink`, `PullRequestStatus`), detection, linking rules, standing and summary. No bb, GitHub or Claude imports; unit tested.
- `server/`: SQLite tables (`pull_requests`, `thread_pull_requests`, `scan_cursors`), the `gh` adapter, the Claude judge (structured output, validated with zod), the thread reader over bb's stored events, and one service that events, RPC, CLI and the poller share.
- Published RPC `pullRequests`, keyed by thread id and tagged `thread:<id>`, so other plugins (the sidebar) read it and refresh when it changes.

Claude credentials come from `ant auth login` (or `ANTHROPIC_API_KEY`); GitHub from `gh auth login`.
