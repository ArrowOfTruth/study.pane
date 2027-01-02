# Working on Study Pane

For any agent that changes this repo. [`readme.md`](readme.md) says what the pane is and how it works, and each folder's readme says what belongs in it. Read the one of a folder before adding a file there. When this repo is part of a larger workspace, that one's rules hold too.

## Everyone can read this repo

- **Nothing private goes in,** not even for a moment: no real course, book, person, email address, or folder, and no name of a private repo. That holds for code, tests, comments, commit messages, and branch names. What was pushed once stays in the history.
- **Tests and examples use the made-up courses** in `tests/helpers/made.up/made_up.py`.
- **A security fault isn't described here** before its fix is out.

## Before you say it's finished

1. `python tools/code.standards/standards.py check`: layout, mistakes, and types, in every language. Nothing counts as only a warning, and an exception is one line with its reason beside it.
2. `python tests/run.py`: every unit test.
3. Only the other tests your change is about, such as `python tests/run.py functional windows notes`. The full set runs on GitHub: [`tests/readme.md`](tests/readme.md) says what runs where.

- **A fault that got through gets a test first,** one that fails because of it. Then it's fixed.
- **Never run the tests labeled `clean windows` on someone's own computer.** They install and uninstall the pane.
- **Never a fixed wait in a test:** wait for what should happen.

## How it's built

- **Both apps show the same pages and go by the same rules,** in `apps/shared/`. What only one device needs goes in `apps/windows/` or `apps/android/`.
- **Never change anything in `built/`.** `python tools/build/build_pages.py` makes it from the TypeScript.
- **What someone wrote is never lost.** Never write over a file that can't be read, and never leave out one side when two devices changed the same thing.
- **No animations,** and nothing that can cost money.
- **A change to how a screen looks** is shown to the person who decides before it's built, and again once it is.
- **Versions aren't fixed, on purpose:** "Always the newest" in [`readme.md`](readme.md) says why.

## Commits and branches

- **[Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/),** signed, and one for each change that stands by itself. The titles of a `feat` or `fix` are for whoever uses the pane.
- **Work happens on a small branch of its own, with all of `main` in it at every push.** Every push is checked by itself, and `main` takes only what passed. Each release needs a person's yes.
- **A change to saving or syncing is reviewed by a second agent** that didn't write it, before `main` has it. Its task is to find an order of events that loses something. These files count:
  - In `apps/android/kotlin/study/pane/app/`: `Saves.kt`, `Sheet.kt`, `Steady.kt`, `History.kt`, `Unsaved.kt`, `Paper.kt`, `Store.kt`, `Sync.kt`, `Pass.kt`, `Drive.kt`, `Rules.kt`, `Asks.kt`, `Known.kt`, `Yours.kt`, `Waits.kt`, and the journal's files once they exist.
  - In `apps/android/page/`: `kept.ts`.
  - In `apps/windows/`: `syncing/`, `progress.ts`, `update.ts`, and `backup.ts`.
- **`release` is the version that's out,** and only a push to it publishes. Nothing is worked on there, and only a commit that passed every test gets in. "How a new version comes out" in [`readme.md`](readme.md) has the steps.
- **Never overwrite a pushed branch, and never go around a hook or a check.**
