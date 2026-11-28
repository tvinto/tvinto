package app.tvinto.player;

import androidx.annotation.Nullable;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.MalformedURLException;
import java.net.URL;

/**
 * Opens an address the way a provider's redirects need. HttpURLConnection
 * follows a redirect only within one protocol: a provider that answers
 * http with a 302 to https (or back) leaves the caller holding the 302 itself
 * -- "ERROR_CODE_IO_BAD_HTTP_STATUS, http: 302" on a phone, 28 November. Media3
 * has its own switch for this (setAllowCrossProtocolRedirects); everything
 * else that reads a stream itself comes through here.
 */
public final class Redirects {
    /** More hops than any provider needs, fewer than a loop. */
    static final int MOST = 8;

    /** Settings applied to each hop's connection before it is opened. */
    public interface Setup {
        void apply(HttpURLConnection connection) throws IOException;
    }

    private Redirects() {}

    /**
     * Opens `address`, following redirects between http and https, and
     * returns the last hop's connection with its response already read;
     * `getURL()` is where it ended up.
     */
    public static HttpURLConnection open(String address, Setup setup) throws IOException {
        String at = address;
        for (int hop = 0; hop <= MOST; hop++) {
            HttpURLConnection connection = (HttpURLConnection) new URL(at).openConnection();
            connection.setInstanceFollowRedirects(false);
            setup.apply(connection);
            String next = target(at, connection.getResponseCode(), connection.getHeaderField("Location"));
            if (next == null) {
                return connection;
            }
            connection.disconnect();
            at = next;
        }
        throw new IOException("too many redirects");
    }

    /** Where a redirect leads, resolved against the address that answered it; null when it is not one. */
    @Nullable
    static String target(String from, int status, @Nullable String location) throws MalformedURLException {
        boolean redirect = status == 301 || status == 302 || status == 303 || status == 307 || status == 308;
        if (!redirect || location == null || location.isEmpty()) {
            return null;
        }
        URL next = new URL(new URL(from), location);
        String protocol = next.getProtocol();
        // Never to file: or anything else a provider's answer could name.
        if (!"http".equals(protocol) && !"https".equals(protocol)) {
            throw new MalformedURLException("redirect to " + protocol);
        }
        return next.toString();
    }
}
