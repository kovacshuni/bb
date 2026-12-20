---
name: hunors-left-sidebar
description: "Mark bb threads done for now (grey provider icon in the sidebar until the thread has new activity) or as needing the user again, list the marks, or change this thread list's layout preferences."
---

# Hunor's left sidebar

A copy of bb's sidebar thread list with one added idea, attention: does a
thread need the user? A thread is **done for now** while the user marked it
so and nothing has happened in it since. Its provider icon turns grey. Work
running in the thread, a question or approval waiting for the user, or any
new activity after the mark makes it **need the user** again (colored icon)
without anyone unmarking it.

```sh
bb hunors-left-sidebar done <threadId>...                # mark done for now (renews an old mark)
bb hunors-left-sidebar done --sub-threads <parentId>...   # every sub-thread of the parent
bb hunors-left-sidebar undone <threadId>...              # needs the user again
bb hunors-left-sidebar list-done [--json]                # stored marks; a mark stops counting after new activity
```

In the app: the thread menu has Done for now / Needs me again and, on a
thread with sub-threads, All sub-threads done for now. The Info tab in the
right sidebar has a "Done for now" switch. Marks change only the icon: the
thread keeps running, stays in its group, and keeps its unread dot.

Marks live in the plugin's own SQLite file, table `done_for_now`
(`thread_id`, `since`). Layout preferences work like bb's Thread list
(`bb hunors-left-sidebar prefs list|get|set|reset`).

To switch back to bb's own list: Settings → Appearance → Thread list, or
`bb settings ui set sidebar.threadListProvider thread-list/thread-list`.
