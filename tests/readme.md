# tests/

Every test of the pane. They're all started by `run.py`:

```
python tests/run.py                every unit test
python tests/run.py kinds          how many tests there are of each type and label
python tests/run.py local --look   which tests this computer can run
python tests/run.py due            which tests a change has made due
```

## Which folder

A test goes by its type. The types are the ones in [this article](https://www.atlassian.com/continuous-delivery/software-testing/types-of-software-testing).

| Folder | For |
|---|---|
| [`unit/`](unit/readme.md) | one function or part by itself |
| [`integration/`](integration/readme.md) | several real parts together |
| [`functional/`](functional/readme.md) | one feature in the real app |
| [`end.to.end/`](end.to.end/readme.md) | a whole study day |
| [`acceptance/`](acceptance/readme.md) | what a person tries before a release |
| [`performance/`](performance/readme.md) | speed and size, with limits |
| [`smoke/`](smoke/readme.md) | does it install and open at all? |

Pick the lowest type that can catch the fault. Start with `unit/`, and go further down the table only if that can't catch it. In a type's folder, there's a folder for each app or part it tests.

[`helpers/`](helpers/readme.md) has no tests. It has what runs them.

## Labels

Every test has labels. They're written down in [`helpers/kinds.json`](helpers/kinds.json), which also says what each one means.

- **What it needs**, exactly one: `linux`, `windows`, `tablet`, or `clean windows`.
- **What else it's for**, as many as fit, such as `security` or `accessibility`.

Where a test can run is a label, never a folder: the same test runs on your own computer and on GitHub.

## Where they run

This repo is public, so GitHub's standard computers are free, and do the heavy work. "Here" is the computer you work on.

1. **Test here while working:** the code check, and only the tests the change is about.
2. **It builds and passes those here before a run on GitHub.** The only exception is what can only be tried there.
3. **Repeat only what failed.** Collect every failure from a run, fix them together, and try those tests here before the next run.
4. **What could change your own programs or files is only tried on GitHub,** on a computer that's thrown away afterward, such as installing or removing an app.
5. **What can't leave this computer is only tested here:** tests that need private files, other people's work, or a program or hardware GitHub doesn't have.
6. **`main` takes nothing untested.**
7. **The full set of tests runs on GitHub,** not here: every night when something changed, and once on the very commit that's released. A finished piece of work only has the tests it touches run there.
8. **A change that touches nearly everything goes there sooner,** once it builds and the quick tests pass here.
9. **Tests that fail now and then are repeated there,** many at once. Only one that has to be watched up close is repeated here.
10. **Only GitHub's standard computers are used.** The larger ones cost money in a public repo too.

How: `python tools/release/github.py check <branch> "<what changed>"` runs every test there that the change touches (`tools/release/touched.py`) and that hasn't passed on this very code. `final <branch> "<what changed>"` runs them all on the commit as it is, before a release, `night` says what the last night showed and brings back what the tests reach, and `repeat <branch> <test> <times>` runs one over and over. The tests that run inside the app (`integration/android/`) have a build of their own there, and `check`, `final`, and the night run them as they do the others. A push starts nothing by itself, on no branch but `release`. When something in the change is risky (`tools/release/risky.py`), `check` says so, and `main` has to wait for a yes.

**Every test without a window has an end.** One that waits for something that never comes fails after 4 minutes, by its name. A file that keeps something open after its last test is ended after 30 seconds, and says what's open ([`helpers/always.ends.ts`](helpers/always.ends.ts)). A round of syncing between devices has 5 minutes, and says where each thread stands. So close what a test opens in `t.after`, which also runs when it fails.

**The quick checks come first, here.** `check` and `final` run the code checks and the tools' own tests before they send anything, side by side, in about two minutes. When one finds a fault, nothing is sent, and it says what was found. Code that has passed them isn't checked twice. `python tools/release/github.py quick` runs only these. `repeat` doesn't wait for them.

**How much of the code the tests reach is measured at night, and only then.** A final pass runs every test once, and doesn't measure. The night runs them once more, measured, when the code changed, and judges it. A line that's listed as without a test (`.github/lines.without.a.test.json`) counts as covered once each of the last 3 nights reached it. Until then it was reached by chance: the night names it, and it's no error. A release takes only code that a night found good (`tools/release/judged.py`), so pick such a commit for `final`: it says so at its end when no night has judged it yet. What can't wait, by the footer `Urgent:` or `Security:`, goes out without that, and the next night judges it. A newer part only does when it corrects a known security flaw.

If this repo ever becomes private, each run there uses up a free amount. The full set of tests then runs here before a push to `main`, and GitHub runs it only at night or when asked.

## When a test fails

Each try that fails has a folder of its own, so a second try never writes over the first: why it failed, what it had read, pictures of the screen, the logs, and the saved files ([`helpers/failures.py`](helpers/failures.py)). Here it's beside the run's other files, and the run names it at its end. On GitHub it's `failed-tests.<job>`, for 14 days.

A test that failed and then passed is listed too: in the run's summary, at the end of `github.py check`, and by `python tools/release/github.py tries <run>`, with `--json` for a program.

## A new test

Put it in the folder of its type, and give it a line with its labels in `kinds.json`. This says what's missing:

```
python tests/run.py kinds test
```

This repo is public, so nothing private goes into a test. Tests run on made-up courses, never on real ones.
