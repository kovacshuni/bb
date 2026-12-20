Hunor's left sidebar: bb's sidebar thread list, plus attention, "does this thread need me?".

## What you get

Everything bb's own Thread list does, plus:

- **Done for now**: a thread you marked shows a grey, faded provider icon, until something new happens in it. Running work, a question waiting for you, or new activity after the mark turns the icon back to color by itself.
- **Done for now / Needs me again** in every thread menu, and for several selected threads at once.
- **All sub-threads done for now** on a thread with sub-threads.
- A **Done for now** switch in the right sidebar's Info tab.
- `bb hunors-left-sidebar done|undone|list-done` for the command line and agents.

## How it is built

- `attention/domain`: the model and the one rule, `attentionOf(mark, activity)`, plus `decide(command, marks)`. No bb imports; unit tested.
- `attention/server`: the `done_for_now` table in the plugin's `data.db`, adapters for bb's thread tree and realtime, one `AttentionService` that RPC and CLI both call.
- `attention/app`: the windows' read model of marks and the UI adapters (menu actions, Info row).
- The rest is bb's bundled `thread-list` plugin, touched only on lines marked `// hunors-left-sidebar`, so bb's updates merge cleanly.

Pick it, or bb's own list, under Settings → Appearance → Thread list.
