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

What's beside a file ends in `.study.pane.<program>.<number>.tmp` on a computer. The pane never sends it to OneDrive, and one that a crash left goes after an hour, as the pane looks through the courses' folder. If a file can't be moved because a program has it open, the old one stays and it's tried again. `tests/unit/tools/test_written_whole.py` refuses a new line that writes a file any other way.
