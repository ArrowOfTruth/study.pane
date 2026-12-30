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
| `github.py`           | `check` before `main`, `final` before a release, and `night` for what the night showed |
| `touched.py`          | which tests a change touches, so `main` asks for them                          |
| `offer.py`            | whether what changed is a reason for a release                                 |
| `changelog.py`        | writes `changelog.md`                                                          |
| `may_be_released.py`  | what a commit needs before `release` takes it                                  |

To see all of a release without releasing anything, on a commit that has had its `final`:

```
gh workflow run tests.yml --ref <branch> -f kind=rehearsal -f what="rehearse a release"
```
