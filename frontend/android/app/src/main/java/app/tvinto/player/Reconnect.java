package app.tvinto.player;

import androidx.annotation.Nullable;

/**
 * When a film or an episode that would not open is tried again.
 *
 * A provider that allows one connection goes on counting one that died without
 * closing -- a television switched off mid-film -- for a while, and turns the
 * next play away meanwhile (30 November, Sentry TVINTO-7). So a refusal or a
 * silence is tried again a few times, a little later each time, about 20 s in
 * all, before it is said to be a failure. A missing file is not: another try
 * finds it just as missing, and another copy is what helps (CopyFallbackService).
 */
final class Reconnect {

    /** The waits before each try after the first: 2 + 4 + 6 + 8 = 20 s. */
    static final long[] WAITS_MS = {2_000L, 4_000L, 6_000L, 8_000L};

    private Reconnect() {}

    /**
     * How long to wait before trying again after `triedAgain` retries so far
     * ended in this error, or -1 when it is not tried again.
     */
    static long waitBefore(int triedAgain, @Nullable String errorCode) {
        if (triedAgain < 0 || triedAgain >= WAITS_MS.length || !worthRetrying(errorCode)) {
            return -1L;
        }
        return WAITS_MS[triedAgain];
    }

    /** The error a failure is reported with, saying how many retries it had. */
    static String withRetries(String errorCode, int triedAgain) {
        return triedAgain > 0 ? errorCode + ", after " + triedAgain + " retries" : errorCode;
    }

    private static boolean worthRetrying(@Nullable String errorCode) {
        if (errorCode == null || errorCode.contains("HTTP 404") || errorCode.contains("HTTP 410")) {
            return false;
        }
        return errorCode.contains("BAD_HTTP_STATUS") || errorCode.contains("NETWORK")
            || errorCode.contains("ERROR_CODE_TIMEOUT") || errorCode.contains("IO_UNSPECIFIED")
            || errorCode.startsWith("VLC could not play");
    }
}
