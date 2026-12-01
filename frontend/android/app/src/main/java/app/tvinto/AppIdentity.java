package app.tvinto;

import android.content.Context;

/**
 * Which of the two apps this is: the real Tvinto, or the test app installed
 * beside it (`app.tvinto.test`, build.gradle), which answers links of its own
 * so the television's rows and reminders of one never open the other.
 */
public final class AppIdentity {
    private AppIdentity() {}

    /** The link scheme this app answers: `tvinto`, or `tvinto-test` in the test app. */
    public static String scheme(Context context) {
        return context.getString(R.string.link_scheme);
    }

    /** True in the test app, which runs only the code it was built with. */
    public static boolean isTestApp(Context context) {
        return !"tvinto".equals(scheme(context));
    }

    /** A `tvinto:` link, as the web app writes them, in this app's own scheme. */
    public static String ownLink(Context context, String link) {
        return link.startsWith("tvinto:") ? scheme(context) + link.substring("tvinto".length()) : link;
    }
}
