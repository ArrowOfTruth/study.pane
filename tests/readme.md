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

## A new test

Put it in the folder of its type, and give it a line with its labels in `kinds.json`. This says what's missing:

```
python tests/run.py kinds test
```

This repo is public, so nothing private goes into a test. Tests run on made-up courses, never on real ones.
