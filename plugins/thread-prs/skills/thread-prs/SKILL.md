---
name: thread-prs
description: "List, link, unlink or re-judge the GitHub pull requests that belong to a bb thread, or scan threads for them."
---

# Thread pull requests

Each bb thread can have pull requests of its own ("ours") and ones it only
mentions. The plugin finds them in the thread's messages and command output
(URLs, `owner/repo#n`, and `#n` when the repo is clear), checks each with
GitHub, decides "ours" or "mentioned" by rule or with Claude, and polls the
thread's own open PRs in batches.

```sh
bb thread-prs list <threadId> [--json]          # the thread's PRs and where its own stand
bb thread-prs link <threadId> <url|owner/repo#n> # link one as the thread's own
bb thread-prs unlink <threadId> <pr>             # remove; a detected one stays dismissed
bb thread-prs role <threadId> <pr> ours|mentioned
bb thread-prs scan <threadId>... [--sub-threads] # scan from the start (backfill)
```

The right sidebar's Info tab shows the same list under "Pull requests".
Other plugins read `pullRequests` (keyed by thread id) from this plugin's RPC.
