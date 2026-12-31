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
| `risky.py`            | what in a change needs a person's yes before `main` has it, by `risk.json`     |
| `offer.py`            | whether what changed is a reason for a release                                 |
| `changelog.py`        | writes `changelog.md`                                                          |
| `may_be_released.py`  | what a commit needs before `release` takes it                                  |
| `judged.py`           | whether a night found that the tests reach enough of a commit's code           |

`check` and `final` run the quick checks here before they send anything: `github.py quick`, which is `standards.py check` and `github.py own`.

## What needs a yes before `main` has it

Whatever is in `main` can be released by itself. So a person looks at what's risky before it gets there:

```
python tools/release/risky.py
```

It says which rule a change meets, and where. [`risk.json`](risk.json) has the rules, with the files, folders, and lines they go by. A new file that no line of it knows counts as risky, so give it a line. A changed list is judged by the one `main` has, and is risky itself.

`main` takes only a commit with the mark "the check of this push has passed". [`check.yml`](../../.github/workflows/check.yml) gives it at a push, once every part passed at the first try: [`tests/readme.md`](../../tests/readme.md) has the rest. It doesn't look at what's risky: `github.py check` says that when it pushes. A run of the kind `approved` gives the older mark, "tested, so main can have it", for the one change that was said yes to:

```
python tools/release/risky.py name
gh workflow run tests.yml --ref <branch> -f kind=approved -f change=<that name> -f what="let main have it: <branch>"
```

The name stays the same when a change is only moved onto a newer `main`, and is another one as soon as anything in it differs. Then it needs a new yes. Only `changelog.md` is left out of it: `check` writes that from the commits after the yes, and one written by hand is refused.

**It's a rule, and no lock.** Whoever can push here can start that run, or change the workflow that asks. It shows what nobody has looked at yet. It becomes a lock once whoever writes the code can't also approve it: then the yes is the Approve of GitHub, by another account.

A test that needed a second try holds a release back too, until `tests/helpers/known.tries.json` says why it does. An addition there is an exception, so it needs a yes.

How much of the code the tests reach holds one back as well. Only the night measures it, on `main`, and how that part of its run ended is what counts, by the code and not by the commit. A mark that somebody sets is never looked at. With the footer `Urgent:` or `Security:` a release goes out without it. A newer part that others made only does when it corrects a known flaw: one that GitHub's list has, or that its notes name by a CVE or GHSA number. The next night then judges all that's new since the last release that was judged, and until that's enough, only what can't wait is released:

```
python tools/release/judged.py <commit>
```

To see all of a release without releasing anything, on a commit that has had its `final`:

```
gh workflow run tests.yml --ref <branch> -f kind=rehearsal -f what="rehearse a release"
```
