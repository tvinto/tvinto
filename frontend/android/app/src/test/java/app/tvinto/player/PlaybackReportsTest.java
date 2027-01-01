package app.tvinto.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Before;
import org.junit.Test;

/** When a position was reached, which decides between two devices' positions. */
public class PlaybackReportsTest {

    @Before
    public void clear() {
        PlaybackReports.clear();
        PlaybackReports.item("e1");
    }

    @Test
    public void theSamePlaceReportedLaterKeepsItsTime() throws Exception {
        PlaybackReports.position(1500, 2700);
        long reached = PlaybackReports.held().at;
        Thread.sleep(5);
        PlaybackReports.position(1500, 2700);
        assertEquals(reached, PlaybackReports.take().at);
    }

    @Test
    public void anotherPlaceOrAnotherEpisodeIsDatedAnew() throws Exception {
        PlaybackReports.position(1500, 2700);
        long reached = PlaybackReports.held().at;
        Thread.sleep(5);
        PlaybackReports.position(1510, 2700);
        long later = PlaybackReports.held().at;
        assertTrue(later > reached);
        Thread.sleep(5);
        PlaybackReports.item("e2");
        PlaybackReports.position(1510, 2700);
        assertTrue(PlaybackReports.take().at > later);
    }
}
