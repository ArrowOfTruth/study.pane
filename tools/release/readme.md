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
| `offer.py`            | whether what changed is a reason for a release                                 |
| `changelog.py`        | writes `changelog.md`                                                          |
| `may_be_released.py`  | what a commit needs before `release` takes it                                  |
| `judged.py`           | whether a night found that the tests reach enough of a commit's code           |

`check` and `final` run the quick checks here before they send anything: `github.py quick`, which is `standards.py check` and `github.py own`.

## What `main` takes, and what a release needs

`main` takes only a commit with the mark "the check of this push has passed". [`check.yml`](../../.github/workflows/check.yml) gives it at a push, once every part passed at the first try: [`tests/readme.md`](../../tests/readme.md) has the rest. Nobody is asked before that.

**So each release needs a person's yes** to that very commit and version, and nothing releases by itself. `may_be_released.py` says what a program can tell. `github.py final` and `offer.py` say that the yes is needed, too.

A test that needed a second try holds a release back too, until `tests/helpers/known.tries.json` says why it does. An addition there is an exception, with its reason beside it.

How much of the code the tests reach holds one back as well. Only the night measures it, on `main`, and how that part of its run ended is what counts, by the code and not by the commit. A mark that somebody sets is never looked at. With the footer `Urgent:` or `Security:` a release goes out without it. A newer part that others made only does when it corrects a known flaw: one that GitHub's list has, or that its notes name by a CVE or GHSA number. The next night then judges all that's new since the last release that was judged, and until that's enough, only what can't wait is released:

```
python tools/release/judged.py <commit>
```

To see all of a release without releasing anything, on a commit that has had its `final`:

```
gh workflow run tests.yml --ref <branch> -f kind=rehearsal -f what="rehearse a release"
```
