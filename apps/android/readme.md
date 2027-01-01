# apps/android/

What only the Android app has: the pen, its screens, and its own syncing. It's written in Kotlin, and built without Gradle.

What the Windows app needs too doesn't go here. It goes in [`shared/`](../shared/readme.md).

The tests that need no tablet:

```
python tests/run.py unit android
```

[`tools/build/`](../../tools/build/readme.md) builds the app.

A newer version of Google's libraries comes in by itself, once it has been out for 3 days:

1. What the app reaches by a name in them is in [`Reflected.kt`](kotlin/study/pane/app/Reflected.kt). When the new version lacks one, `python tests/run.py unit android Reflected` says which.
2. Make the app work with the new version, and put the new name in that list, or do without it. The list only ever gets shorter.
3. Only if that fails: `python tools/build/updates.py hold <name> <version> <why>`, which holds that one version until the next.

## How a file gets into its place

Every file is written beside its place, the disk is waited for (`Store.settle`), and then it's moved there in one step (`Store.put`). So after a crash, a full disk, or a stop, the place has the file from before or the new one, and never half of one, an empty one, or one with only zeros. [`apps/`](../readme.md) has it for the other programs.

Waiting for the disk takes a few ms, and far longer while the disk has much to do. So it never happens on the main thread, which draws and takes the pen, or while a lock is held that the main thread takes: `Store.lock`, `Known`'s own, and `Update`'s own.

| What puts a file there | Its thread | What it holds as it waits | What it holds as it moves |
|---|---|---|---|
| `Saves.put`, a save of a wksht or notes | in the back | nothing | `Store.lock` |
| `Paper.keep`, when all is erased: the empty one it was | in the back | nothing | `Store.lock` |
| `Paper.keep`, the names in the folder of what isn't saved yet | in the back | nothing | nothing |
| `Unsaved`, a save that couldn't get into its place | main as a wksht opens, a sync's, or a save's | no wait: `Saves.put` did | `Store.lock` |
| `Store.keep`, this device's progress | the page's own, not main | `keeping` | `keeping`, `Store.lock` |
| `Waits`, what you made that can't be in its place yet | the page's own, not main | its own | its own |
| `Store.add`, what another app shares | in the back | nothing | `Store.lock` |
| `Pass`, what comes from OneDrive | a sync's | nothing | `Store.lock`, on main for the wksht that's open |
| `Kept.ahead`, the copy of a wksht that's replaced | a sync's, or in the back | nothing | `Store.lock` and `Kept`'s own, on main for the wksht that's open |
| `Kept.back`, one that's put back | in the back | nothing | `Store.lock` and `Kept`'s own |
| `Known.write`, what the last sync knew | a sync's | `Known`'s for writing | the same |
| `Lent`, a file that's fetched to open it | in the back | nothing | nothing |
| `Pass`, the names of all that came in a first sync, and of OneDrive's copy before yours goes up | a sync's | nothing | nothing |
| `Update`, a newer version of the app | a sync's, or in the back | `getting` | `getting` |
| `Follow`, this device's address | its own | nothing | nothing |
| `Sheets`, small pictures of notes | the page's own, not main | nothing | nothing |

- **A file that was moved can still go by its old name after a crash,** for up to a minute on f2fs, the kind of disk that most tablets and phones have. So for what you made yourself, a save, this device's progress, what's shared to it, and a wksht that's put back, the folder is waited for too (`Store.settleNames`), before anything says it's saved. What comes from OneDrive isn't: it comes again. What's known of it is moved after it, and the disk takes moves in their order, so nothing counts as here that isn't. The same goes for the copy of a wksht that's replaced by OneDrive's: it's there before the new one is, since both are on this disk.
- **What isn't moved on this disk doesn't keep to that order:** a setting (`SharedPreferences`) is on the disk right away, and what went to OneDrive stays there. So before either of them counts on files that were moved, their folder is waited for: the whole folder before a first sync says it has everything (`Store.begin`), or this device's own progress could be missing after a crash, and a new one would go up over it. The same goes for that progress when it comes back later, for the copy of OneDrive's wksht before yours replaces it there, and for a newer version of the app before it's noted that one was looked for.
- **The order of the locks,** so that no two threads wait for each other: `keeping`, then `Store.lock`, then `Kept`'s, then `Known`'s own. `Known`'s for writing comes before `Known`'s own, and is never taken with `Store.lock` held.
- **What's copied before the lock can be out of date once it's held.** So the check value of the copy, or which file it's of, is compared again under the lock. If you wrote on it since, it's copied once more, and after three times with the lock held. What's kept never lacks the last strokes.
- **The tests refuse a wait on the main thread:** `Store.settle` writes it down as a fault, and every test on a tablet looks for that. `tests/unit/tools/test_written_whole.py` refuses a new line that writes a file any other way.
