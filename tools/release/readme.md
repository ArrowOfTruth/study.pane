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

`check` and `final` run the quick checks here before they send anything: `github.py quick`, which is `standards.py check` and `github.py own`.

## What `main` takes, and what a release needs

`main` takes only a commit with the mark "the check of this push has passed". [`check.yml`](../../.github/workflows/check.yml) gives it at a push, once every part passed at the first try: [`tests/readme.md`](../../tests/readme.md) has the rest. Nobody is asked before that.

**So each release needs a person's yes** to that very commit and version, and nothing releases by itself. `may_be_released.py` says what a program can tell. `github.py final` and `offer.py` say that the yes is needed, too.

A test that needed a second try holds a release back too, until `tests/helpers/known.tries.json` says why it does. An addition there is an exception, with its reason beside it.

How much of the code the tests reach holds nothing back. The night reports it (`standards.py coverage`), and no release asks for it.

To see all of a release without releasing anything, on a commit that has had its `final`:

```
gh workflow run tests.yml --ref <branch> -f kind=rehearsal -f what="rehearse a release"
```
