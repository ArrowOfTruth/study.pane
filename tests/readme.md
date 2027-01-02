# tests/

Every test of the pane. They're all started by `run.py`:

```
python tests/run.py                every unit test
python tests/run.py kinds          how many tests there are of each type and label
python tests/run.py local --look   which tests this computer can run
```

## Which folder

A test goes by its type. The types are the ones in [this article](https://www.atlassian.com/continuous-delivery/software-testing/types-of-software-testing).

| Folder | For |
|---|---|
| [`unit/`](unit/readme.md) | one function or part by itself |
| [`integration/`](integration/readme.md) | several real parts together |
| [`functional/`](functional/readme.md) | one feature in the real app |
| [`end.to.end/`](end.to.end/readme.md) | a whole study day |
| [`performance/`](performance/readme.md) | speed and size, with limits |
| [`smoke/`](smoke/readme.md) | does it install and open at all? |

Pick the lowest type that can catch the fault. Start with `unit/`, and go further down the table only if that can't catch it. In a type's folder, there's a folder for each app or part it tests.

[`helpers/`](helpers/readme.md) has no tests. It has what runs them.

## What a test needs

Its folder says that too, so there's no list to keep: `linux` (nothing but the tools), `windows`, `tablet`, or `clean windows`. [`helpers/kinds.py`](helpers/kinds.py) works it out, and `python tests/run.py kinds tablet` lists the ones that need a tablet. The same test runs on your own computer and on GitHub.

## Where they run

This repo is public, so GitHub's standard computers are free, and do the heavy work. "Here" is the computer you work on.

1. **Test here while working:** the code check, and only the tests the change is about.
2. **It builds and passes those here before a run on GitHub.** The only exception is what can only be tried there.
3. **Repeat only what failed.** Collect every failure from a run, fix them together, and try those tests here before the next run.
4. **What could change your own programs or files is only tried on GitHub,** on a computer that's thrown away afterward, such as installing or removing an app.
5. **What can't leave this computer is only tested here:** tests that need private files, other people's work, or a program or hardware GitHub doesn't have.
6. **`main` takes nothing untested.**
7. **Every push to a branch is checked by itself,** always by the same tests: the code checks, every unit test, a look for anything private, whether the packed pane opens at all, and every test inside the app. Nobody picks them.
8. **The full set of tests runs on GitHub,** not here: every night when something changed, and once on the very commit that's released.
9. **Tests that fail now and then are repeated there,** many at once. Only one that has to be watched up close is repeated here.
10. **Only GitHub's standard computers are used.** The larger ones cost money in a public repo too.

**How a push is checked.** [`agents.not.main.not.release.always.baseline.tests.yml`](../.github/workflows/agents.not.main.not.release.always.baseline.tests.yml) starts at each push to any branch but `main` and `release`, and runs on the very commit that was pushed. A newer push to the branch ends the check of the one before. A commit that has the mark already isn't tested again, such as the one a new branch begins at: the check looks for the mark first, and ends. What's quick comes first, so a unit test that fails is told in a few minutes, before a virtual tablet starts. At its end, [`helpers/every_test.py`](helpers/every_test.py) counts: every test there is, by the files, has to have run and passed at the first try. Then the commit gets the mark "the check of this push has passed", which `main` asks for. When a test was left out, failed, or needed a second try, it gets none.

**Every test without a window has an end.** One that waits for something that never comes fails after 4 minutes, by its name. A file that keeps something open after its last test is ended after 30 seconds, and says what's open ([`helpers/always.ends.ts`](helpers/always.ends.ts)). A round of syncing between devices has 5 minutes, and says where each thread stands. So close what a test opens in `t.after`, which also runs when it fails.

**The quick checks here** are for what's told sooner: `python tools/release/github.py check` runs the code checks and the tools' own tests, side by side, in about two minutes. When one finds a fault, nothing is sent. Then it pushes, and gives the link of the run. Code that has passed them isn't checked twice. `python tools/release/github.py quick` runs only these. A plain `git push` is checked on GitHub just the same.

**What a push doesn't run:** the tests in the pane's windows, the ones on a tablet from the outside, the installer, and how fast it all is. Those run at night, on `main`, and before a release. `python tools/release/github.py final <branch> "<what changed>"` runs them all on the commit as it is, `night` says what the last night showed and brings back what the tests reach, and `repeat <branch> <test> <times>` runs one over and over.

**How much of the code the tests reach is measured at night, and only then.** A final pass runs every test once, and doesn't measure. The night runs them once more, measured, and writes a report into its run's summary (`standards.py coverage`): how much is reached in each folder, and the lines changed in the last 7 days that no test reaches. Nothing waits for it: no release, no `main`, and no list to keep. A report that can't be made says so, and fails nothing.

If this repo ever becomes private, each run there uses up a free amount. The full set of tests then runs here before a push to `main`, and GitHub runs it only at night or when asked.

## When a test fails

Each try that fails has a folder of its own, so a second try never writes over the first: why it failed, what it had read, pictures of the screen, the logs, and the saved files ([`helpers/failures.py`](helpers/failures.py)). Here it's beside the run's other files, and the run names it at its end. That's all a run in windows leaves here: a test that passed leaves nothing. Every run has one folder, in `pane.tests/` in the computer's folder for temporary files ([`helpers/temporary.py`](helpers/temporary.py)), and first takes away every other one in which nothing changed for a day: also of another copy of the code, and also what's kept of a failed try. On GitHub it's `failed-tests.<job>`, for 14 days.

The pictures of a test that passes are kept too, to see at a release which screens changed ([`tools/release/`](../tools/release/readme.md#every-screen-that-changed)). On a window, `shot` has them say the same each time. A new test on a tablet that takes a picture goes in a list in [`helpers/taken.py`](helpers/taken.py), and says so if it isn't.

A test that failed and then passed is listed too: in the run's summary, and by `python tools/release/github.py tries <run>`, with `--json` for a program.

## A new test

Put it in the folder of its type. That's all: it's found there, and runs at the next push or the next night. A test on a tablet also goes in the list `TESTS` in [`helpers/tablet.py`](helpers/tablet.py), and one inside the app in `INSIDE` in [`integration/android/inside.py`](integration/android/inside.py). One in `Inside.kt` that no list runs is told at the next push.

This repo is public, so nothing private goes into a test. Tests run on made-up courses, never on real ones.
