package app.tvinto.player;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class ReconnectTest {

    private static final String REFUSED = "ERROR_CODE_IO_BAD_HTTP_STATUS (HTTP 403)";

    @Test
    public void triesARefusalAgainFourTimesInAbout20Seconds() {
        long total = 0L;
        for (int tried = 0; tried < 4; tried++) {
            long wait = Reconnect.waitBefore(tried, REFUSED);
            assertEquals(2_000L * (tried + 1), wait);
            total += wait;
        }
        assertEquals(20_000L, total);
    }

    @Test
    public void stopsAfterTheLastTry() {
        assertEquals(-1L, Reconnect.waitBefore(4, REFUSED));
    }

    @Test
    public void triesSilencesAndTimeoutsAgain() {
        assertEquals(2_000L, Reconnect.waitBefore(0, "ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT"));
        assertEquals(2_000L, Reconnect.waitBefore(0, "ERROR_CODE_IO_NETWORK_CONNECTION_FAILED"));
        assertEquals(2_000L, Reconnect.waitBefore(0, "ERROR_CODE_TIMEOUT"));
        assertEquals(2_000L, Reconnect.waitBefore(0, "VLC could not play this"));
    }

    @Test
    public void doesNotTryAMissingFileOrADecoderAgain() {
        assertEquals(-1L, Reconnect.waitBefore(0, "ERROR_CODE_IO_BAD_HTTP_STATUS (HTTP 404)"));
        assertEquals(-1L, Reconnect.waitBefore(0, "no decoder on this device managed hevc 3840x2160 (ERROR_CODE_DECODER_INIT_FAILED)"));
        assertEquals(-1L, Reconnect.waitBefore(0, null));
    }

    @Test
    public void saysHowManyRetriesAFailureHad() {
        assertEquals(REFUSED + ", after 4 retries", Reconnect.withRetries(REFUSED, 4));
        assertEquals(REFUSED, Reconnect.withRetries(REFUSED, 0));
    }
}
