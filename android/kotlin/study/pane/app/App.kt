package study.pane.app;

import android.app.Activity;
import android.app.Application;
import android.os.Bundle;

/** Tells Live whether any screen of the app is in front. */
public final class App extends Application {
    @Override public void onCreate() {
        super.onCreate();
        registerActivityLifecycleCallbacks(new ActivityLifecycleCallbacks() {
            private int on; // two beside each other can both be in front
            @Override public void onActivityResumed(Activity a) { if (++on == 1) Live.front(App.this, true); }
            @Override public void onActivityPaused(Activity a) { if (--on == 0) Live.front(App.this, false); }
            @Override public void onActivityCreated(Activity a, Bundle b) { }
            @Override public void onActivityStarted(Activity a) { }
            @Override public void onActivityStopped(Activity a) { }
            @Override public void onActivitySaveInstanceState(Activity a, Bundle b) { }
            @Override public void onActivityDestroyed(Activity a) { }
        });
    }
}
