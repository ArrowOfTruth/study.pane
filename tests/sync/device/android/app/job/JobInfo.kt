package android.app.job;

import android.content.ComponentName;

public class JobInfo {
    public static final int NETWORK_TYPE_UNMETERED = 2, NETWORK_TYPE_NOT_ROAMING = 3;
    public int getNetworkType() { return NETWORK_TYPE_NOT_ROAMING; }
    public static class Builder {
        public Builder(int id, ComponentName its) { }
        public Builder setRequiredNetworkType(int n) { return this; }
        public Builder setPeriodic(long n) { return this; }
        public Builder setPersisted(boolean b) { return this; }
        public Builder setMinimumLatency(long n) { return this; }
        public Builder setUserInitiated(boolean b) { return this; }
        public Builder setEstimatedNetworkBytes(long down, long up) { return this; }
        public JobInfo build() { return new JobInfo(); }
    }
}
