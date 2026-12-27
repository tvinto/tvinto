package app.tvinto.player;

import android.content.Context;

import androidx.media3.common.C;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;

/**
 * How a Media3 player asks a provider for a stream, and what it does when it
 * is refused: the full player's and the guide preview's alike. It goes with
 * its player when the full player takes the preview's over -- the preview kept
 * it, and a channel taken over was never tried again (27 December).
 *
 * One request per attempt at opening a stream, not four. Media3 retries a
 * failed load three times by itself, a second or two apart. On the TV emulator
 * a refused channel was asked for four times in three seconds -- and on a
 * one-connection subscription those extra requests are what gets an address
 * blocked. While nothing has played yet an HTTP refusal is final and reported
 * at once; the web app decides about a second attempt. Once a picture has
 * arrived, a hiccup part way through is retried: a film's as Media3 does, a
 * channel's with longer between, while what is loaded plays on.
 */
final class StreamLoads extends DefaultLoadErrorHandlingPolicy {

    /** Added before each retry of a refused channel, up to the last: 2, 4, 6, then 8 s. */
    private static final long LIVE_STEP_MS = 2_000L;
    private static final long LIVE_LONGEST_MS = 8_000L;

    private final boolean live;
    private final PlaylistAddresses playlists = new PlaylistAddresses();
    /** Whether the stream now open has shown a picture. */
    volatile boolean pictured = false;

    StreamLoads(boolean live) {
        this.live = live;
    }

    /** A stream is about to be opened from its own address: nothing of the last one counts. */
    void opening() {
        pictured = false;
        playlists.clear();
    }

    @Override
    public long getRetryDelayMsFor(LoadErrorInfo info) {
        boolean refused = info.exception instanceof HttpDataSource.InvalidResponseCodeException;
        if (refused && !pictured) {
            return C.TIME_UNSET;
        }
        if (refused && live) {
            return Math.min(LIVE_STEP_MS * info.errorCount, LIVE_LONGEST_MS);
        }
        return super.getRetryDelayMsFor(info);
    }

    /**
     * What makes the player's sources.
     *
     * Patient with a slow provider. Media3 gives up on a request after 8 s.
     * Near midnight on 26 September a user's provider took 9 to 15 s to answer
     * for a catch-up playlist -- it had taken a fifth of a second an hour
     * before -- so every attempt timed out, was retried, timed out again, and
     * the player closed after half a minute of "Opening". Each retry is also
     * one more request on a one-connection subscription. Waiting longer for
     * the one request is kinder on both counts.
     */
    DefaultMediaSourceFactory sources(Context context) {
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(20_000)
            // A provider's 302 from http to https or back (Sentry TVINTO-5).
            .setAllowCrossProtocolRedirects(true);
        DefaultDataSource.Factory plain = new DefaultDataSource.Factory(context, http);
        return new DefaultMediaSourceFactory(() -> new PlaylistDataSource(plain.createDataSource(), playlists))
            .setLoadErrorHandlingPolicy(this);
    }
}
