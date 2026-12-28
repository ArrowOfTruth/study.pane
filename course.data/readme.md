# course.data/

Scripts that read the courses and make data for the pane, such as the list of flashcards.

A course's own files don't go here, and neither does anything private. This repo is public.

Each script tests itself on made-up cases. This runs those tests, with the other tools' tests:

```
python tests/run.py unit tools
```
