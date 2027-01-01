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
