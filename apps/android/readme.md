# apps/android/

What only the Android app has: the pen, its screens, and its own syncing. It's written in Kotlin, and built without Gradle.

What the Windows app needs too doesn't go here. It goes in [`shared/`](../shared/readme.md).

The tests that need no tablet:

```
python tests/run.py unit android
```

[`tools/build/`](../../tools/build/readme.md) builds the app.
