# What the pane and the app are built with

| Where | What | License |
|---|---|---|
| The pane for Windows | [Electron](https://www.electronjs.org), copyright Electron contributors and GitHub Inc. | MIT: [electron.txt](electron.txt) |
| In the pane for Windows | [koffi](https://koffi.dev), copyright Niels Martignène, which asks Windows when a global hotkey is let go. It has Node.js' node-addon-api in it, copyright Node.js API collaborators | MIT: in `resources/app/node_modules/koffi`, beside `study.pane.exe` |
| Inside Electron | Chromium, Node.js, FFmpeg, and the rest of what they use | in `LICENSES.chromium.html`, beside `study.pane.exe` |
| The Windows installer | [NSIS](https://nsis.sourceforge.io), copyright its contributors, put together by [electron-builder](https://www.electron.build), copyright Loopline Systems | zlib/libpng and MIT, each on its own site |
| The Android app | Google's AndroidX libraries and Material Components, copyright The Android Open Source Project; Guava's ListenableFuture and Error Prone's annotations, copyright Google LLC; Kotlin's library, coroutines, and annotations, copyright JetBrains s.r.o.; JSpecify, copyright The JSpecify Authors | Apache 2.0: [apache-2.0.txt](apache-2.0.txt) |

`apps/android/libs.txt` names each part of the Android app and its version. None of them is changed.

The flashcards are scheduled by FSRS-6, an openly published method. It's written here anew.
