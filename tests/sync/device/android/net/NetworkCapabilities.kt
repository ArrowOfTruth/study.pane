package android.net;

public class NetworkCapabilities {
    public static final int NET_CAPABILITY_NOT_METERED = 11, NET_CAPABILITY_TEMPORARILY_NOT_METERED = 25;
    public boolean hasCapability(int c) { return true; }
}
