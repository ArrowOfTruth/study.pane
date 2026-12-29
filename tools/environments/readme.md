# tools/environments/

Where the code is checked, tested, and built, instead of on the computer itself. `linux/` is a container: it gets a copy of the code, and is gone afterwards.

What it runs doesn't go here. The checks are in [`code.standards/`](../code.standards/readme.md), the builds in [`build/`](../build/readme.md), and the tests in [`tests/`](../../tests/readme.md). A place for what needs a Windows comes later, in `windows/`.

You need [Docker](https://docs.docker.com/get-started/get-docker/), and Python to start it. Every other tool is in the image. Make that first, and again when a list of tools has changed:

```
python tools/environments/container.py image
```

Then name a task. What it made and said is in `containers/<task>/` of the folder for what is tried (`PANE_AWAY`, or `.study.pane` in your own):

```
python tools/environments/container.py checks
python tools/environments/container.py fix
python tools/environments/container.py tools
python tools/environments/container.py unit
python tools/environments/container.py integration
python tools/environments/container.py performance
python tools/environments/container.py coverage
python tools/environments/container.py judge --since <commit>
python tools/environments/container.py build windows
python tools/environments/container.py build android
python tools/environments/container.py build android measured
```

`tools` plants a fault for each check, to see that it's found. `build android measured` makes the app that [`covered.py`](../../tests/helpers/covered.py) needs on a virtual tablet, signed with a key that's gone with the container.

`checks <folder>` checks another repo with the same settings. That one can be private: only what a check reads is handed over, and what it says is printed and kept nowhere.

`fix` lays out the code as the checks want it, and corrects what a tool can safely. The container gives out a patch, which is put in here only if the files are still as they were handed over. `fix <folder>` does it in another repo.

`coverage` measures what all of those tests reach, and puts the numbers where `covered.py report` counts them with the windows' and the tablets'. It never fails for being too low.

`judge` says whether what was measured is enough, as `standards.py coverage` does: at least 90 in a hundred branches of each language, never less than the last release had, and every new or changed line since that commit reached by a test. With a folder after `judge`, it's about another repo, and nothing is said of which. With `--released`, and only when nothing's wrong, the numbers are kept in the repo as the release's (`.github/coverage.at.last.release.json`), to go into a commit. The container never gets the repo's history: only the files as they were at that commit, and what was measured.

After `unit`, `integration`, or `performance`, name a part or some tests to run only those: `unit container updates`, or `integration syncing 4000 300` for 300 random rounds from number 4000.

A task has no internet, can't change your code, and is never given a key. [`linux/compose.yaml`](linux/compose.yaml) has all its limits.
