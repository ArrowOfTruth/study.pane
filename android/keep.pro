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
# and for a save beside the screen (Saver), which stands in for the PDF
-keep interface androidx.pdf.EditablePdfDocument { *; }
-keep interface androidx.pdf.PdfDocument { *; }
