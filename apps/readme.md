# apps/

The pane itself: everything that ends up on a device. It's two apps, and what they share.

- [`windows/`](windows/readme.md): the computer's app
- [`android/`](android/readme.md): the tablet's and phone's app
- [`shared/`](shared/readme.md): what both use

What only builds or tests the pane doesn't go here. It goes in [`tools/`](../tools/readme.md) or [`tests/`](../tests/readme.md).

## Every file is whole

No program of ours writes a file where it is. It's written beside its place, the disk is waited for, and then it's moved there in one step. So a crash, a full disk, or a stop leaves the file from before or the new one, and nothing broken syncs. Before anything you made counts as saved, its new name is waited for too: until the disk has that, a crash leaves the file from before. The same goes before anything that a crash here doesn't take back counts on a file that was moved: OneDrive, a list on another disk, or a setting of the app's. One way for each language:

- **TypeScript:** [`windows/whole.ts`](windows/whole.ts). `wholeLater` is for what a click or a key may wait for: both waits for the disk are in the back, and only the move is in one step. `whole` is for what has to be there before the next line, such as when the pane ends.
- **Kotlin:** `Store.settle` and `Store.put`, with who waits where in [`android/`](android/readme.md)
- **Python:** [`course.data/whole_file.py`](../course.data/whole_file.py)

One file is written where it is, a line at a time: the device's log, below. Nothing counts on it.

What's beside a file ends in `.study.pane.<program>.<number>.tmp` on a computer. The pane never sends it to OneDrive, and one that a crash left goes after an hour, as the pane looks through the courses' folder. If a file can't be moved because a program has it open, the old one stays and it's tried again. `tests/unit/tools/test_written_whole.py` refuses a new line that writes a file any other way.

## Each device writes down what went wrong

The log is for whoever looks into a fault later. No screen shows it. It's `study.pane/cloud.sync/logs/<device>/<year>.<month>.txt`, and it goes to OneDrive with everything else there. Each device writes only its own.

```
2027.01.02 09:14:03 -0600 | 2027.102.3 | save failed | kite.101/product/wksht/a.pdf: ENOSPC
```

- **What's in it:** when the app started and why it ended the last time, an error that nobody caught, a save that failed and the next one that worked, a PDF's process that ended, strokes that were put back, a damaged file that was set aside, and a note whose two texts were both kept. On the computer also a sync or a nightly copy that failed.
- **What never is:** what you wrote or typed, a key, a sign-in, or an account's name. An error can quote any of these, so only its kind and where it was are written, and its words only when they're the system's or our own.
- **It never fails anything else, and nothing waits for it.** A line that can't be written is dropped. When there's little room on the disk, it waits in memory, so what you wrote has the room first.
- **A line is there whole or not at all.** It's added in one write, and one that came only in part is cut off again.
- **An error that ends the app** is written in one short file outside the synced folder, and nothing else is done then. The next start puts it in the log.
- **It stays small:** 300 lines a day at most, the last of which says so, and three months.
- **It never counts as waiting, and no sync starts for it.** It goes with the next one, after everything else.

It's [`windows/device.log.ts`](windows/device.log.ts), and [`DeviceLog.kt`](android/kotlin/study/pane/app/DeviceLog.kt) with the `Log` files beside it. A new kind of line is one call: `failed`, `worked`, or `say`.
