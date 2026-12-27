package app.tvinto.guide;

import android.content.Context;
import android.util.AttributeSet;

import androidx.annotation.Nullable;

import com.getcapacitor.CapacitorWebView;

import java.lang.ref.WeakReference;

/**
 * The app's WebView, which goes on looking visible to the page while a
 * library loads out of sight (card 58).
 *
 * The foreground service keeps the process running, but Chromium freezes a
 * page that has been hidden for about five minutes: on the phone emulator a
 * message between two ports of the page itself did not arrive in 90 s, and a
 * first load's shows, filed after that point, crawled until the screen came
 * on. The page learns it is hidden from this view's window visibility, so
 * while LibraryLoadService runs the view passes the window on as visible, and
 * tells the page the truth again when the service stops.
 *
 * And for a moment whenever the native player asks the page something. A
 * newer WebView freezes the page a minute after the player covers it, and
 * from then on a channel key went unanswered (27 December).
 *
 * Laid out in place of Capacitor's own WebView by res/layout/
 * capacitor_bridge_layout_main.xml, which overrides the library's.
 */
public class LoadingWebView extends CapacitorWebView {

    @Nullable
    private static volatile WeakReference<LoadingWebView> current;

    /** True while a library load holds the app running. */
    private static volatile boolean held;

    /** How long the page is kept awake to answer the player: longer than finding a channel's address takes. */
    private static final long AWAKE_MS = 10_000L;
    /** True while the page is kept awake to answer. */
    private static boolean woken;
    private final Runnable sleepAgain = () -> {
        woken = false;
        tellPage();
    };

    /** The window's visibility as it really is. */
    private int windowVisibility = VISIBLE;

    public LoadingWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
        current = new WeakReference<>(this);
    }

    /** Called by LibraryLoadService as it starts and stops, on the main thread. */
    static void setHeld(boolean on) {
        held = on;
        WeakReference<LoadingWebView> reference = current;
        LoadingWebView view = reference == null ? null : reference.get();
        if (view != null && view.windowVisibility != VISIBLE) {
            view.tellPage();
        }
    }

    /** Wakes the page for as long as an answer takes. On the main thread, before it is asked. */
    public static void wake() {
        WeakReference<LoadingWebView> reference = current;
        LoadingWebView view = reference == null ? null : reference.get();
        if (view == null || view.windowVisibility == VISIBLE) {
            return;
        }
        woken = true;
        view.tellPage();
        view.removeCallbacks(view.sleepAgain);
        view.postDelayed(view.sleepAgain, AWAKE_MS);
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        windowVisibility = visibility;
        tellPage();
    }

    private void tellPage() {
        super.onWindowVisibilityChanged(held || woken ? VISIBLE : windowVisibility);
    }
}
