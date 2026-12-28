"""Python loads this at every start, when tools/covered.py measures what the tests reach."""

import coverage

coverage.process_startup()
