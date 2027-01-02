# tools/release/

Testing on GitHub, releasing, looking for anything private, and the readme's pictures.

Making the apps doesn't go here. It goes in [`build/`](../build/readme.md).

To look for anything private before it's pushed:

```
python tools/release/find_private.py
```

A release is a push to the branch `release`, and nothing else is one:

| Script                | What it's for                                                                  |
| --------------------- | ------------------------------------------------------------------------------ |
| `github.py`           | `check` before a push, `final` before a release, and `night` for what the night showed |
| `offer.py`            | whether a release is offered: at most once in 7 days, unless it can't wait      |
| `changelog.py`        | writes `changelog.md`                                                          |
| `may_be_released.py`  | what a commit needs before `release` takes it                                  |
| `screens.py`          | one page with every screen that changed since the last release                  |

`check` and `final` run the quick checks here before they send anything: `github.py quick`, which is `standards.py check` and `github.py own`.

## What `main` takes, and what a release needs

`main` takes only a commit with the mark "the check of this push has passed". [`agents.not.main.not.release.always.baseline.tests.yml`](../../.github/workflows/agents.not.main.not.release.always.baseline.tests.yml) gives it at a push, once every part passed at the first try: [`tests/readme.md`](../../tests/readme.md) has the rest. Nobody is asked before that.

**A release goes out when two things are true,** and nothing else is asked:

1. **Every test passed on that very commit, at the first try:** the pane's windows, the tablets, inside the app, and the clean Windows. A final pass counts, and so does the run of the night when it was of that commit. `may_be_released.py` says so. A test that failed and then passed holds the release back, without exceptions: it's a fault to look into. A computer or a download that failed may have another try.
2. **The human developer pressed Approve on GitHub.** That's their one yes for a release.

How much of the code the tests reach holds nothing back. The night reports it (`standards.py coverage`), and no release asks for it.

## How a release goes

1. **It's offered** (`offer.py`, each night): at most once in 7 days for an ordinary one, and at once when a commit has the footer `Urgent:` or `Security:`, or a newer part corrects a security fault.
2. **Every test passes** on one commit of `main`: the night's run of it, or `github.py final`.
3. **That commit is pushed to `release`.** [`humans.release.always.publish.release.yml`](../../.github/workflows/humans.release.always.publish.release.yml) starts, and first ends an earlier release that still waits. Then it gets the packages ready that were tested, and says in the run's summary what Approve does and what's in the release.
4. **The job "waits for Approve" waits.** The human developer opens the run, presses **Review deployments**, chooses `packages`, and presses **Approve and deploy**, or **Reject**. Until then nothing has the key, and nothing is signed.
5. **It goes out.** The job first looks whether somebody really approved it, signs the app, and releases both.

A release that waits ends by itself after 30 days ([GitHub's limits](https://docs.github.com/en/actions/reference/limits)), and its packages are kept for 14.

The lock is on GitHub, and not in this repo: the environment `packages` has the key, gives it only to the branch `release`, and has the human developer as its required reviewer. Whoever starts a release can't approve it.

## Every screen that changed

The tests take pictures of the screens while they check them. Before a release, one page shows each screen that isn't as it was in the last release: before, after, and its drawing where there is one.

```
python tools/release/screens.py page <number of the run that it goes out from> <an empty folder> --drawings <folder>
```

- **Where the pictures are:** each job of a run keeps its own as `screens.<job>`, for 14 days. A release has those of its version in `screens.zip`, beside its packages. They're put there once it's out, and never hold it back. The pane and the app don't look at that file.
- **The first time** the last release has none, and the page says so.
- **What counts as changed:** more than `DOTS` dots that differ by more than `LEVEL` (`screens.py`), since the same screen drawn twice differs a little. When none differs by more than `EDGE`, it's up to `EDGES` dots, as along a round edge. What says something else each time, such as the time of day, says the same in every picture ([`steady.ts`](../../tests/helpers/steady.ts), [`taken.ts`](../../tests/helpers/taken.ts), and [`taken.py`](../../tests/helpers/taken.py)). What can't is a gray box in the tablets' pictures (`VARIES` and `ANYWHERE` in `taken.py`), so a change under it doesn't show.
- **Only a strip:** GitHub's virtual tablets draw without a graphics card, and sometimes leave a strip of what was there before across a page, up to `STRIP` dots high. When nothing else differs in a tablet's picture, it's shown last, in a group of its own that says so. It's never left out, since a real change can be as low as that. Larger parts can stay too, the same each time: a change under one of those doesn't show.
- **Which tests have any:** every window's test, and a tablet's in `SAME_DAY` and `REAL_DAY` (`taken.py`). The ones that show the real day are never the same, so they aren't kept (`NOT_KEPT`).
- **A drawing** is found by the line in the readme beside it: "`built.<screen>.<device>.png`: `tests/<file>` took it, as `<picture>.png`". It's the file with `mockup` in place of `built`.

## A practice release

It goes the same way, with the same wait, and nothing goes out. It needs a commit on which every test has passed:

```
gh workflow run tests.yml --ref <branch> -f kind=rehearsal -f what="practice a release: <why>"
```

It waits in an environment of its own, `practice-release`, which has the same reviewer and no key. It can't use `packages`, since that only takes the branch `release`. A newer practice release, or another run of the tests on that branch, ends one that waits.
