---
name: hunors-left-sidebar
description: "Mark bb threads done for now (grey provider icon in the sidebar = not waiting for the user) or as needing the user again, list them, or change this thread list's layout preferences."
---

# Hunor's left sidebar

This plugin is a copy of bb's sidebar thread list that adds one state, done
for now: the thread is not waiting for the user, so its provider icon in the
sidebar turns grey. Threads that need the user keep the colored icon.

```sh
bb hunors-left-sidebar done <threadId>...     # grey icon: not waiting for the user
bb hunors-left-sidebar undone <threadId>...   # colored icon: needs the user again
bb hunors-left-sidebar list-done [--json]     # list done-for-now thread ids
```

In the app: a thread's menu has Done for now / Needs me again and, on a
thread with sub-threads, All sub-threads done for now. The Info tab in the
right sidebar has a "Done for now" switch. The state changes only the icon:
the thread keeps running, stays in its group, and keeps its unread dot.

Layout preferences work like bb's Thread list (`bb hunors-left-sidebar prefs
list`, `get`, `set`, `reset`), stored separately from the bundled list's.

To switch back to bb's own list, pick it in Settings → Appearance → Thread
list, or `bb settings ui set sidebar.threadListProvider thread-list/thread-list`.
