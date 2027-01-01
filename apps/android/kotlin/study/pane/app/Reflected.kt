package study.pane.app

import android.os.Build
import android.util.Log
import java.lang.reflect.AccessibleObject
import java.lang.reflect.AnnotatedElement
import java.lang.reflect.Field
import java.lang.reflect.Method
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Every part of Google's libraries that they keep to themselves, and that the app reaches with
 * reflection, by its name.
 *
 * A newer version can rename it or drop it, and the compiler doesn't see that: the name is only
 * words to it. So this is the one list of them, History reads and changes only what's on it, and
 * ReflectedTest looks for each in the version the app is built with. A build that lacks one fails
 * there. keep.pro has R8 leave them all as they are, which the same test sees to.
 *
 * The list only ever gets shorter. Each has the class it's in, its name there, and its type. One
 * without a name is the class itself: the app knows it by what it's called.
 */
internal enum class Reflected(
  val type: String,
  val field: String? = null,
  val method: String? = null,
  /** What the method is given, or nothing. */
  val takes: String? = null,
  /** The type of the field, or of what the method gives. */
  val gives: String? = null,
  /** The first Android it's used on, or nothing if that's all of them. */
  val from: Int? = null,
) {
  // ---- the PDF's view
  PAGE_LATER(
    type = "androidx.pdf.view.PdfView",
    field = "deferredScrollTarget",
    gives = "androidx.pdf.view.DeferredScrollTarget",
  ),

  // ---- the wksht's screen
  MARKS_VIEW(type = SCREEN, field = "annotationView", gives = MARKS),
  TOUCH_LISTENER(type = SCREEN, field = "pdfContentLayoutTouchListener", gives = TOUCHES),
  PEN_HANDLER(type = SCREEN, field = "wetStrokesViewTouchHandler", gives = PEN),
  STROKE_PAGES(type = SCREEN, field = "strokeIdToPageNumMap", gives = MAP),
  STROKES_LISTENER(
    type = SCREEN,
    field = "wetStrokesOnFinishedListener",
    gives = "androidx.pdf.ink.WetStrokesOnFinishedListener",
  ),
  PEN_SETTER(type = SCREEN, method = "updateDrawingMode", takes = MODE, gives = NOTHING),
  LETS_WRITE(type = TOUCHES, field = "isAnnotationInteractionEnabled", gives = BOOLEAN),
  STROKE(
    type = PEN,
    field = "currentStrokeId",
    gives = "androidx.ink.authoring.InProgressStrokeId",
  ),
  STROKE_PAGE(
    type = PEN,
    field = "currentPageInfo",
    gives = "androidx.pdf.annotation.PageInfoProvider\$PageInfo",
  ),
  PEN_GUESS(
    type = PEN,
    field = "motionEventPredictor",
    gives = "androidx.input.motionprediction.MotionEventPredictor",
  ),

  // ---- marks along words
  LIGHTS(type = MARKS, field = "inProgressHighlightsView", gives = WORDS),
  LIGHTS_JOBS(type = WORDS, field = "viewScope", gives = "kotlinx.coroutines.CoroutineScope"),
  LIGHTS_HANDLER(type = WORDS, field = "touchHandler", gives = WORDS_PEN),
  LIGHTS_ALL(type = WORDS, field = "activeHighlights", gives = MAP),
  LIGHT(
    type = WORDS_PEN,
    field = "currentAnnotationId",
    gives = "androidx.pdf.annotation.highlights.models.InProgressHighlightId",
  ),

  // ---- what the screen knows, and how a save went
  MANAGER(
    type = MODEL,
    field = "annotationsManager",
    gives = "androidx.pdf.annotation.manager.PdfAnnotationsManager",
  ),
  RECORDS(type = MODEL, field = "recordsHistoryManager", gives = RECORDER),
  SAVE_STATE(
    type = MODEL,
    field = "_applyEditsStatus",
    gives = FLOW,
  ),
  SAVE_NONE(type = "androidx.pdf.ink.model.ApplyEditsState\$Ready"),
  SAVE_DONE(
    type = "androidx.pdf.ink.model.ApplyEditsState\$Success",
    field = "handle",
    gives = "androidx.pdf.PdfWriteHandle",
  ),
  SAVE_FAILED(
    type = "androidx.pdf.ink.model.ApplyEditsState\$Failure",
    field = "error",
    gives = "java.lang.Throwable",
  ),

  // ---- what's on the pages, and Undo
  HANDLES(
    type = PAGES,
    field = "handleRegistry",
    gives = "androidx.pdf.annotation.registry.AnnotationHandleRegistry",
  ),
  OPERATIONS(
    type = PAGES,
    field = "operationsTracker",
    gives = "androidx.pdf.annotation.operations.AnnotationOperationsTracker",
  ),
  READ_PAGES(
    type = PAGES,
    field = "annotationsRepository",
    gives = "androidx.pdf.annotation.repository.AnnotationsRepository",
  ),
  RECORD_LISTS(
    type = RECORDER,
    field = "annotationRecordsHistory",
    gives = "androidx.pdf.annotation.history.AnnotationRecordsHistory",
  ),
  UNDO_LIST(type = LISTS, field = "undoStack", gives = LINKED),
  REDO_LIST(type = LISTS, field = "redoStack", gives = LINKED),
  CAN_UNDO(type = LISTS, field = "_canUndo", gives = FLOW),
  CAN_REDO(type = LISTS, field = "_canRedo", gives = FLOW),

  // ---- the row of pens
  TOOLS(
    type = TOOLBAR,
    field = "viewModel",
    gives = "androidx.pdf.view.annotation.AnnotationToolbarViewModel",
  ),
  TOOLS_LISTENER(
    type = TOOLBAR,
    field = "annotationToolbarListener",
    gives = "androidx.pdf.view.annotation.AnnotationToolbarView\$AnnotationToolbarListener",
  ),

  // ---- the program that reads the PDF
  PDF_FILE(
    type = DOCUMENT,
    field = "fileDescriptor",
    gives = "android.os.ParcelFileDescriptor",
  ),
  PDF_LINE(
    type = DOCUMENT,
    field = "connection",
    gives = "androidx.pdf.service.connect.PdfServiceConnection",
  ),
  PDF_WORKS(
    type = DOCUMENT,
    field = "batchPdfAnnotationsProcessor",
    gives = "androidx.pdf.annotation.processor.BatchPdfAnnotationsProcessor",
  ),
  PDF_WORD(type = DOCUMENT, field = "password", gives = "java.lang.String"),

  /** Steady calls it without reflection, but it's there only for Google's own tests. */
  DRAFT_STEPS(type = "androidx.pdf.EditsDraft", method = "getOperations", gives = "java.util.List"),

  // ---- what the ink library draws with
  INK_SHAPES(
    type = "androidx.ink.authoring.InProgressStrokesView",
    field = "inProgressShapesView",
    gives = SHAPES,
  ),
  INK_STATE(type = SHAPES, field = "initializedState", gives = STATE),
  INK_DRAWS(
    type = STATE,
    field = "renderHelper",
    gives = "androidx.ink.authoring.internal.InProgressStrokesRenderHelper",
  ),
  INK_STROKES(type = STATE, field = "inProgressStrokesManager", gives = STROKES),
  INK_PAUSE(
    type = STROKES,
    method = "setPauseStrokeCohortHandoffs",
    takes = BOOLEAN,
    gives = NOTHING,
  ),

  /** An older Android has another one, which needs none of what Guard does. */
  INK_DRAWER(type = DRAWER, from = NEWER),
  INK_DRAW(type = DRAWER, method = "requestDraw", gives = NOTHING, from = NEWER),
  INK_THREAD(
    type = DRAWER,
    field = "renderThreadExecutor",
    gives = "$DRAWER\$ScheduledExecutor",
    from = NEWER,
  ),
  INK_PLACE(type = DRAWER, field = "currentViewport", gives = PLACE, from = NEWER),
  INK_BUFFERS(type = PLACE, field = "buffersState", gives = BUFFERS, from = NEWER),
  INK_BUFFERS_NOW(
    type = BUFFERS,
    field = "stateInternal",
    gives = "java.util.concurrent.atomic.AtomicReference",
    from = NEWER,
  ),
  INK_IS_CLEAN(
    type = "$DRAWER\$BuffersState",
    field = "inactiveIsReady",
    gives = BOOLEAN,
    from = NEWER,
  ),
  INK_DRAWING(type = PLACE, field = "renderThreadState", gives = DRAWING, from = NEWER),
  INK_DRAWING_TO(
    type = DRAWING,
    field = "drawingTo",
    gives = "$DRAWER\$BufferData",
    from = NEWER,
  );

  private val isSaid = AtomicBoolean()
  private val lacks: String
    get() = "Google's library has no $this"

  /** The field or method itself, or the class, once it was asked for and is there. */
  @Volatile private var found: AnnotatedElement? = null

  private fun found(): AnnotatedElement? =
    found
      ?: try {
        look(checkNotNull(Reflected::class.java.classLoader)).also { its ->
          (its as? AccessibleObject)?.isAccessible = true
          found = its
        }
      } catch (e: ReflectiveOperationException) {
        say(e)
        null
      }

  /** Looks for it in the library that's there, and starts nothing of it. */
  fun look(loader: ClassLoader): AnnotatedElement {
    val its = Class.forName(type, false, loader)
    return when {
      field != null -> its.getDeclaredField(field)
      method == null -> its
      takes == null -> its.getDeclaredMethod(method)
      takes == BOOLEAN -> its.getDeclaredMethod(method, Boolean::class.javaPrimitiveType)
      else -> its.getDeclaredMethod(method, Class.forName(takes, false, loader))
    }
  }

  /** Says whether the library has it. If not, that's in the log. */
  fun isThere(): Boolean = found() != null

  /** Gives the field, which can be read and changed. */
  fun field(): Field = checkNotNull(found() as? Field) { lacks }

  /** Gives the method, which can be called. */
  fun method(): Method = checkNotNull(found() as? Method) { lacks }

  /**
   * Says whether this is the class of it. If it isn't on an Android where it should be, a newer
   * library has another one in its place, and that's in the log.
   */
  fun isTypeOf(its: Any): Boolean {
    val isIt = its.javaClass.name == type
    if (!isIt && isHere()) say(ClassCastException("it's a ${its.javaClass}"))
    return isIt
  }

  /** Says whether it's used on this Android. */
  fun isHere(): Boolean = from == null || Build.VERSION.SDK_INT >= from

  /** Writes down that it's missing, once for each start of the app. */
  private fun say(why: Exception) {
    if (!isSaid.getAndSet(true)) Log.e("pane", lacks, why)
  }

  override fun toString(): String = listOfNotNull(type, field ?: method).joinToString(".")
}

private const val SCREEN = "androidx.pdf.ink.EditablePdfViewerFragment"
private const val TOUCHES = "androidx.pdf.ink.PdfContentLayoutTouchListener"
private const val PEN = "androidx.pdf.ink.WetStrokesViewTouchHandler"
private const val MODE = "androidx.pdf.ink.state.AnnotationDrawingMode"
private const val MODEL = "androidx.pdf.ink.EditableDocumentViewModel"
private const val MARKS = "androidx.pdf.annotation.AnnotationsView"
private const val WORDS = "androidx.pdf.annotation.highlights.InProgressHighlightsView"
private const val WORDS_PEN = "androidx.pdf.annotation.highlights.WetHighlightsViewTouchHandler"
private const val PAGES = "androidx.pdf.annotation.manager.PdfDocumentAnnotationsManager"
private const val RECORDER = "androidx.pdf.annotation.history.AnnotationRecordsHistoryManager"
private const val LISTS = "androidx.pdf.annotation.history.AnnotationRecordsHistoryImpl"
private const val TOOLBAR = "androidx.pdf.view.annotation.AnnotationToolbarView"
private const val DOCUMENT = "androidx.pdf.SandboxedPdfDocument"
private const val SHAPES = "androidx.ink.authoring.InProgressShapesView"
private const val STATE = "$SHAPES\$InitializedState"
private const val STROKES = "androidx.ink.authoring.internal.InProgressStrokesManager"

/** What it draws with since Android 13, and the parts of that. */
private const val NEWER = Build.VERSION_CODES.TIRAMISU
private const val DRAWER = "androidx.ink.authoring.internal.CanvasInProgressStrokesRenderHelperV33"
private const val PLACE = "$DRAWER\$Viewport"
private const val BUFFERS = "$PLACE\$buffersState\$1"
private const val DRAWING = "$PLACE\$renderThreadState\$1"
private const val MAP = "java.util.Map"
private const val FLOW = "kotlinx.coroutines.flow.MutableStateFlow"
private const val LINKED = "java.util.LinkedList"
private const val BOOLEAN = "boolean"
private const val NOTHING = "void"
