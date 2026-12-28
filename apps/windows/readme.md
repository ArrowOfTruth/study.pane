# apps/windows/

What only the Windows app has: its windows, reading the courses, and syncing. It runs in Electron.

What the Android app needs too doesn't go here. It goes in [`shared/`](../shared/readme.md).

A test of one feature, in the real pane with hidden windows:

```
python tests/run.py functional windows notes
```
