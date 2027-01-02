package study.pane.app

import java.io.IOException

/** A file that's no journal, or one whose header this version can't read. Nothing in it is lost. */
internal class UnreadableJournalException(message: String) : IOException(message)
