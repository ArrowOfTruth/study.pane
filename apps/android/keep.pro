# What R8 has to leave as it is when it drops the parts of Google's library the app doesn't use.
-dontobfuscate
-dontwarn **
-keep class study.pane.app.** { *; }
# reached by name: the wksht screen's pen and finger handling (Hand), and Kotlin's main thread
-keepclassmembers class androidx.pdf.ink.EditablePdfViewerFragment { *; }
-keep class androidx.pdf.service.PdfDocumentServiceImpl { *; }
-keep class kotlinx.coroutines.android.** { *; }
-keep class androidx.ink.** { *; }
-keep class androidx.pdf.view.annotation.brush.model.BrushSizes { *; }
# and for Undo, the lasso, and the pens (History, Lasso, Pens)
-keepclassmembers class androidx.pdf.ink.EditableDocumentViewModel { *; }
-keep class androidx.pdf.annotation.history.** { *; }
-keep class androidx.pdf.annotation.models.KeyedAnnotationRecord* { *; }
-keep class androidx.pdf.view.annotation.AnnotationToolbarView { *; }
-keep class androidx.pdf.view.annotation.AnnotationToolbarViewModel { *; }
-keep class androidx.pdf.annotation.manager.PdfDocumentAnnotationsManager { *; }
-keep class androidx.pdf.annotation.registry.** { *; }
-keep class androidx.pdf.annotation.operations.** { *; }
-keep class androidx.pdf.annotation.PdfAnnotationsEditor { *; }
-keep class androidx.pdf.annotation.manager.PdfAnnotationsManager { *; }
-keep class androidx.pdf.ink.WetStrokesViewTouchHandler { *; }
-keep class androidx.pdf.annotation.repository.** { *; }
# and for the stroke that stays when the pen's button is pressed in it, on words too (Sheet)
-keepclassmembers class androidx.pdf.annotation.AnnotationsView { *; }
-keepclassmembers class androidx.pdf.annotation.highlights.InProgressHighlightsView { *; }
-keepclassmembers class androidx.pdf.annotation.highlights.WetHighlightsViewTouchHandler { *; }
# and for what draws the strokes on a page (Drawn), which stands in for theirs
-keep interface androidx.pdf.annotation.drawer.PdfAnnotationDrawerFactory { *; }
-keep interface androidx.pdf.annotation.drawer.PdfAnnotationDrawer { *; }
# and for how a save went that's still going on when the screen is gone (Sheet)
-keep class androidx.pdf.ink.model.ApplyEditsState* { *; }
# and for what the pen did during such a save (Hand)
-keepclassmembers class androidx.pdf.ink.PdfContentLayoutTouchListener { *; }
# and for the page it's sent to (Guard)
-keepclassmembers class androidx.pdf.view.PdfView { androidx.pdf.view.DeferredScrollTarget deferredScrollTarget; }
# and for a save beside the screen (Saver), which stands in for the PDF
-keep interface androidx.pdf.EditablePdfDocument { *; }
-keep interface androidx.pdf.PdfDocument { *; }
# and for when the program that reads the PDF has ended (Steady)
-keepclassmembers class androidx.pdf.SandboxedPdfDocument { *; }
# what the pen's native code (libgraphics-core.so) looks up by name when it's loaded, and calls.
# The library asks for it itself, but only through -if rules, which R8 doesn't always follow: once
# it left most of this out. left_out in build_app.py looks at what came out
-keep class androidx.graphics.surface.JniBindings { native <methods>; }
-keep class androidx.opengl.EGLBindings { native <methods>; }
-keep class androidx.hardware.SyncFenceBindings { native <methods>; }
-keep class androidx.hardware.SyncFenceV19 { native <methods>; int dupeFileDescriptor(); }
-keep interface androidx.graphics.surface.SurfaceControlCompat$TransactionCommittedListener { *; }
-keep interface androidx.graphics.surface.SurfaceControlCompat$TransactionCompletedListener { *; }
