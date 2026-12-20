Hunor's left sidebar: bb's sidebar thread list, plus "done for now".

## What you get

Everything bb's own Thread list does (pinned threads, custom sections, projects, machines, nested threads, drag to reorder, read-status grouping), plus:

- **Done for now**: a thread that isn't waiting for you shows a grey, faded provider icon. Threads that need you keep the colored icon.
- **Done for now / Needs me again** in every thread menu, and for several selected threads at once.
- **All sub-threads done for now** on a thread with sub-threads.
- A **Done for now** switch in the right sidebar's Info tab.
- `bb hunors-left-sidebar done|undone|list-done` for the command line and agents.

## How it works

It is a copy of bb's bundled `thread-list` plugin. The done-for-now set is stored in this plugin's storage and pushed to every open window over realtime. Layout preferences are stored separately from the bundled list's.

Pick it, or bb's own list, under Settings → Appearance → Thread list.
