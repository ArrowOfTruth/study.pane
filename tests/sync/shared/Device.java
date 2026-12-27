package study.pane.app;

import java.io.File;
import java.io.IOException;
import java.util.Map;

/** One device with the app on it. Each has its own copy of the app's classes, so what one keeps in memory is its own. */
public interface Device {
    String sync() throws InterruptedException;                              // once through, and what it said went wrong
    String write(String path, String more) throws IOException;              // write on a wksht, or on a page of notes that may not be there yet
    void rest();                                                            // the pen was put down for a while
    void busy(boolean on);                                                  // or is at work, without a stroke yet
    void progress(String course, String text) throws IOException;           // mark something done
    void open(String path) throws IOException;
    String open();
    Map<String, String> asks();                                             // what you have to choose about: the two versions you're asked about
    boolean answer(String path, String which, String of);
    int waiting();
    Map<String, String> files() throws IOException;
    Map<String, String> kept() throws IOException;
    byte[] blank(String head) throws IOException;                           // the pages for a class's notes
    boolean empty(File f) throws IOException;                               // whether nothing is written on them
    String hash(File f) throws IOException;
    String decide(String here, String base, String there, boolean yours, boolean own);
    String kind(String path);
    boolean yours(String path);
}
