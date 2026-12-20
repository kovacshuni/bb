# Hunor's left sidebar

A copy of bb's bundled `plugins/thread-list` with one domain added: attention ("does this thread need me?").
A thread marked **done for now** shows a grey provider icon until it has new activity. See PLUGIN_OVERVIEW.md.

## Where it lives

- Hunor's fork `kovacshuni/bb` (`upstream` = `get-bb/bb`). Work happens on branch `hunors-left-sidebar`, which is
  built on the bb release Hunor has installed (`desktop-v0.52.0` as of 2026-12-20); it is merged into the fork's
  `main` with `--no-ff`. Keep the local checkout on `hunors-left-sidebar` until the installed bb app is at least as
  new as `main`: the running plugin loads from this folder, and building against newer bb code can break it.
- Installed as a path plugin from this folder; picked with `sidebar.threadListProvider = hunors-left-sidebar/hunors-left-sidebar`.
- After a change: `bb plugin reload hunors-left-sidebar`. Commit messages are one plain sentence, no Jira key.

## Structure

- `attention/domain/`: the model and the one rule, `attentionOf(mark, activity)`, plus `decide(command, marks)`.
  No bb imports; unit tested (`attention.test.ts`).
- `attention/server/`: table `done_for_now(thread_id, since)` in the plugin's `data.db`, adapters, `AttentionService`,
  RPC and CLI entrypoints.
- `attention/app/`: the windows' read model of marks and the UI adapters.
- Everything else is bb's `thread-list` code. Touch it only on lines marked `// hunors-left-sidebar`, so merging bb's
  updates to `plugins/thread-list` stays easy (copy their changes over, keep the marked lines).

## How Hunor wants it built

- Domain first: core objects, then tables, then rules and layers. Smallest version that does what was asked; no
  history tables or extra columns until a concrete need exists.
- Calm UI: one muted text color, color only where it carries state, no red or yellow highlights, no extra numbers,
  no empty sections. Offer a few mockups to choose from before building UI.
