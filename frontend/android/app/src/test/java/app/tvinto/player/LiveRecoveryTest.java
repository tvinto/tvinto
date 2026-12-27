package app.tvinto.player;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class LiveRecoveryTest {

    private static final String REFUSED = "ERROR_CODE_IO_BAD_HTTP_STATUS (HTTP 509)";
    private static final long MINUTE = 60_000L;

    private final LiveRecovery recovery = new LiveRecovery();

    @Test
    public void triesNothingAgainBeforeTheFirstPicture() {
        assertEquals(-1L, recovery.waitBefore(REFUSED, 0L));
        assertEquals(0, recovery.retries());
    }

    @Test
    public void waitsLongerEachTimeAndThenGivesUp() {
        recovery.pictured();
        assertEquals(2_000L, recovery.waitBefore(REFUSED, 0L));
        assertEquals(4_000L, recovery.waitBefore(REFUSED, 2_000L));
        assertEquals(6_000L, recovery.waitBefore(REFUSED, 6_000L));
        assertEquals(8_000L, recovery.waitBefore(REFUSED, 12_000L));
        assertEquals(-1L, recovery.waitBefore(REFUSED, 20_000L));
        assertEquals(4, recovery.retries());
    }

    @Test
    public void recoversThreeTimesInTenMinutesAndNotAFourth() {
        for (int time = 0; time < LiveRecovery.MOST_RECOVERIES; time++) {
            recovery.pictured();
            assertEquals(2_000L, recovery.waitBefore(REFUSED, time * MINUTE));
        }
        recovery.pictured();
        assertEquals(-1L, recovery.waitBefore(REFUSED, 3 * MINUTE));
        assertEquals(3, recovery.retries());
    }

    @Test
    public void recoversAgainOnceTheFirstIsTenMinutesOld() {
        for (int time = 0; time < LiveRecovery.MOST_RECOVERIES; time++) {
            recovery.pictured();
            recovery.waitBefore(REFUSED, time * MINUTE);
        }
        recovery.pictured();
        assertEquals(-1L, recovery.waitBefore(REFUSED, LiveRecovery.WITHIN_MS - 1L));
        assertEquals(2_000L, recovery.waitBefore(REFUSED, LiveRecovery.WITHIN_MS));
    }

    @Test
    public void startsOverForAnotherChannel() {
        recovery.pictured();
        recovery.waitBefore(REFUSED, 0L);
        recovery.opened();
        assertEquals(-1L, recovery.waitBefore(REFUSED, 1_000L));
        recovery.pictured();
        assertEquals(2_000L, recovery.waitBefore(REFUSED, 2_000L));
        assertEquals(1, recovery.retries());
    }

    @Test
    public void triesWhateverStopsAChannelExceptAMissingDecoder() {
        String[] again = {
            "ERROR_CODE_PARSING_MANIFEST_MALFORMED", "ERROR_CODE_IO_BAD_HTTP_STATUS (HTTP 404)", "ERROR_CODE_BEHIND_LIVE_WINDOW",
            "ERROR_CODE_IO_NETWORK_CONNECTION_FAILED", StartWatch.CODE, LiveRecovery.ENDED, "VLC could not play this"
        };
        for (String code : again) {
            LiveRecovery fresh = new LiveRecovery();
            fresh.pictured();
            assertEquals(code, 2_000L, fresh.waitBefore(code, 0L));
        }
        recovery.pictured();
        assertEquals(-1L, recovery.waitBefore("no decoder on this device managed hevc 3840x2160 (ERROR_CODE_DECODING_FAILED)", 0L));
        assertEquals(-1L, recovery.waitBefore("ERROR_CODE_DECODER_INIT_FAILED", 0L));
        assertEquals(-1L, recovery.waitBefore(null, 0L));
    }
}
