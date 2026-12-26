package study.pane.app;

import kotlin.coroutines.Continuation;
import kotlin.coroutines.CoroutineContext;
import kotlin.coroutines.intrinsics.IntrinsicsKt;

/** Calls Google's library where it answers later (a Kotlin suspend function), and gives the answer on the main thread. */
final class Later {
    interface Ask { Object ask(Continuation<Object> k); }
    interface Then { void then(Object answer, Throwable wrong); }

    static void call(Ask ask, Then then) {
        Continuation<Object> k = new Continuation<Object>() {
            @Override public CoroutineContext getContext() { return kotlinx.coroutines.Dispatchers.getMain(); }
            @Override public void resumeWith(Object r) {
                Throwable wrong = null;
                try { kotlin.ResultKt.throwOnFailure(r); } catch (Throwable e) { wrong = e; }
                then.then(wrong == null ? r : null, wrong);
            }
        };
        Object r;
        try { r = ask.ask(k); } catch (Throwable e) { then.then(null, e); return; }
        if (r != IntrinsicsKt.getCOROUTINE_SUSPENDED()) k.resumeWith(r);
    }
}
