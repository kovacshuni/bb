# Hunor's left sidebar

A copy of bb's bundled `plugins/thread-list` that adds "done for now": a thread marked so shows a grey provider icon
until it has new activity. See PLUGIN_OVERVIEW.md.

## Where it lives

- Hunor's fork `kovacshuni/bb` (`upstream` = `get-bb/bb`), branch `hunors-left-sidebar`, merged into the fork's `main`.
- Installed as a path plugin from this folder; picked with `sidebar.threadListProvider = hunors-left-sidebar/hunors-left-sidebar`.
- After a change: `bb plugin reload hunors-left-sidebar`.
