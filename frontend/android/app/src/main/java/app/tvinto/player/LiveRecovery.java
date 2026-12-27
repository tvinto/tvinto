package app.tvinto.player;

import androidx.annotation.Nullable;

import java.util.ArrayDeque;

/**
 * When a live channel that was playing, and was then refused or dropped, is
 * opened again (27 December: a channel refused with HTTP 509 after a minute
 * closed the player at once). With Reconnect's waits, and bounded twice: the
 * tries of one recovery, and the recoveries in ten minutes. Without the
 * second a channel refused every minute would be opened again for ever, on a
 * provider that counts connections.
 *
 * Nothing here before the first picture: a channel that will not open is told
 * so at once, as it always was. The times are given, so this can be tested.
 */
final class LiveRecovery {

    static final int MOST_RECOVERIES = 3;
    static final long WITHIN_MS = 10L * 60L * 1000L;
    /** The failure's code when a channel, which has no end, came to one. */
    static final String ENDED = "the channel ended";

    /** When each recovery still counted began. */
    private final ArrayDeque<Long> begun = new ArrayDeque<>();
    private boolean played = false;
    /** Tries since the last picture; 0 while it plays. */
    private int tries = 0;
    private int allTries = 0;

    /** Another channel, or this one opened afresh by the viewer. */
    void opened() {
        begun.clear();
        played = false;
        tries = 0;
        allTries = 0;
    }

    /** A picture arrived. */
    void pictured() {
        played = true;
        tries = 0;
    }

    /** How long to wait before opening the channel again after this failure, or -1 when it is not. */
    long waitBefore(@Nullable String errorCode, long nowMs) {
        if (!played || tries >= Reconnect.WAITS_MS.length || !worthRetrying(errorCode)) {
            return -1L;
        }
        if (tries == 0) {
            while (!begun.isEmpty() && nowMs - begun.peekFirst() >= WITHIN_MS) {
                begun.removeFirst();
            }
            if (begun.size() >= MOST_RECOVERIES) {
                return -1L;
            }
            begun.addLast(nowMs);
        }
        allTries++;
        return Reconnect.WAITS_MS[tries++];
    }

    /** How often this channel was opened again, for the failure's report. */
    int retries() {
        return allTries;
    }

    /**
     * Unlike a film's (Reconnect), a missing address or an unreadable playlist
     * is tried again too: it was there and readable a moment ago, and a
     * provider at its limit may answer with either. A missing decoder is not.
     */
    private static boolean worthRetrying(@Nullable String errorCode) {
        if (errorCode == null || errorCode.startsWith("no decoder") || errorCode.contains("DECOD")) {
            return false;
        }
        return errorCode.contains("ERROR_CODE_IO_") || errorCode.contains("ERROR_CODE_PARSING_")
            || errorCode.contains("ERROR_CODE_TIMEOUT") || errorCode.contains("BEHIND_LIVE_WINDOW")
            || errorCode.equals(StartWatch.CODE) || errorCode.equals(ENDED)
            || errorCode.startsWith("VLC could not play");
    }
}
