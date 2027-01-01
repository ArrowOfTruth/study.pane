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

`check` and `final` run the quick checks here before they send anything: `github.py quick`, which is `standards.py check` and `github.py own`.

## What `main` takes, and what a release needs

`main` takes only a commit with the mark "the check of this push has passed". [`check.yml`](../../.github/workflows/check.yml) gives it at a push, once every part passed at the first try: [`tests/readme.md`](../../tests/readme.md) has the rest. Nobody is asked before that.

**A release goes out when two things are true,** and nothing else is asked:

1. **Every test passed on that very commit, at the first try:** the pane's windows, the tablets, inside the app, and the clean Windows. A final pass counts, and so does the run of the night when it was of that commit. `may_be_released.py` says so. A test that failed and then passed holds the release back, without exceptions: it's a fault to look into. A computer or a download that failed may have another try.
2. **The human developer pressed Approve on GitHub.** That's their one yes for a release.

How much of the code the tests reach holds nothing back. The night reports it (`standards.py coverage`), and no release asks for it.

To see all of a release without releasing anything, on a commit that has had its `final`:

```
gh workflow run tests.yml --ref <branch> -f kind=rehearsal -f what="rehearse a release"
```
