# Study Pane

One place to see and do what your courses ask for: a window on a Windows computer, and an Android app for a tablet or a phone that syncs with your own OneDrive.

It shows each chapter's reading, vids, and worksheets, plays the vids beside the worksheet they go with, keeps your progress on every device, and has a calendar, flashcards (scheduled with FSRS), concept maps, and class notes. On the tablet, you write on the worksheets with a pen.

It's made for one person's own courses, kept as plain folders and Markdown files. The code is here to look at. It has no license, so all rights are reserved.

## What's here

| Folder | What it has |
|---|---|
| `source/` | the pane: `main.js` has the windows, `courses.js` reads the courses, and `page/` has what you see |
| `source/android/` | the Android app, in Java, built without Gradle by `build_app.py`. Its main screen is the pane's own `page/` |
| `source/tests/` | the tests: each part's rules (`unit/`), the windows (`windows/`), the Android app on a virtual tablet (`tablet/`), and syncing (`sync/`) |
| `tools/` | testing on GitHub, the record of what passed, putting a tested version in use, and the packages, with the Windows installer (`installer/`) |

## What a course looks like

A course is a folder with `agent/course/course.json` in it, beside the other courses. `source/kinds.json` says what kinds of files it can have, and where. To see one, make the six made-up courses that the tests use (needs Python and FFmpeg):

```
python -m pip install -r source/tests/needs.txt
python source/tests/made_up.py
```

## Trying it

The newest [release](https://github.com/ArrowOfTruth/study.pane/releases/latest) has an installer for Windows and the Android app. Both offer later versions by themselves. Or from the code, on Windows, with Node.js and Python:

```
python source/get_program.py <an empty folder>
program\study.pane.exe
```

The first time, it asks for the folder that has your courses.

## Tests

```
node source/tests/run.js                each part's own rules
node source/tests/run.js --windows      the windows
python source/tests/tablet.py           the Android app, on virtual tablets
python source/tests/sync/run.py         syncing
```

GitHub runs them at every push to `main`.

## Other people's work

`notices/` names what the pane and the app are built with, and has their licenses.
