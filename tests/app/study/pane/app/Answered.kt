package study.pane.app

import java.nio.file.Path
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.io.TempDir

/** Tests that have a new device each, and a stand-in for Microsoft that answers what it asks. */
internal open class Answered {
  /** Where the device's files are. */
  @TempDir lateinit var folder: Path

  /** The stand-in, and the device. */
  protected lateinit var its: Answers

  /** Makes both. */
  @BeforeEach
  @Suppress("MissingUseCall") // it's closed after the test
  fun prepare() {
    its = Answers(folder.toFile())
  }

  /** Ends both. */
  @AfterEach
  fun tidy() {
    its.close()
  }
}
