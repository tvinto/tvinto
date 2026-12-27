package app.tvinto.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PlaylistAddressesTest {

    private static final String CHANNEL = "http://a.test/live/1.m3u8";
    private static final String FIRST = "http://b.test/one/1.m3u8";
    private static final String SECOND = "http://b.test/two/1.m3u8";

    private final PlaylistAddresses addresses = new PlaylistAddresses();

    @Test
    public void keepsToWhereTheRedirectLed() {
        assertEquals(CHANNEL, addresses.addressFor(CHANNEL));
        addresses.answered(CHANNEL, FIRST);
        assertEquals(FIRST, addresses.addressFor(CHANNEL));
        assertEquals(FIRST, addresses.addressFor(FIRST));
    }

    @Test
    public void goesBackToTheChannelOnceTheRedirectFails() {
        addresses.answered(CHANNEL, FIRST);
        // Media3 repeats a plain playlist at the redirect's address, not the channel's.
        assertTrue(addresses.failed(FIRST));
        assertEquals(CHANNEL, addresses.addressFor(FIRST));
        addresses.answered(FIRST, SECOND);
        assertEquals(SECOND, addresses.addressFor(FIRST));
        assertEquals(SECOND, addresses.addressFor(CHANNEL));
    }

    @Test
    public void asksNoSecondTimeWhenTheChannelItselfIsRefused() {
        assertFalse(addresses.failed(CHANNEL));
        addresses.answered(CHANNEL, FIRST);
        addresses.failed(FIRST);
        assertFalse(addresses.failed(FIRST));
    }

    @Test
    public void leavesAPlaylistWithNoRedirectAlone() {
        addresses.answered(CHANNEL, CHANNEL);
        assertEquals(CHANNEL, addresses.addressFor(CHANNEL));
        assertFalse(addresses.failed(CHANNEL));
    }

    @Test
    public void forgetsEverythingWhenTheChannelIsOpenedAgain() {
        addresses.answered(CHANNEL, FIRST);
        addresses.clear();
        assertEquals(CHANNEL, addresses.addressFor(CHANNEL));
        assertEquals(FIRST, addresses.addressFor(FIRST));
    }

    @Test
    public void knowsAPlaylistFromAPieceOrAFilm() {
        assertTrue(PlaylistDataSource.isPlaylist(CHANNEL + "?token=1"));
        assertFalse(PlaylistDataSource.isPlaylist("http://a.test/live/1/seg-1.ts"));
        assertFalse(PlaylistDataSource.isPlaylist("http://a.test/movie/1.mkv?x=.m3u8"));
        assertFalse(PlaylistDataSource.isPlaylist("file:///x.m3u8"));
    }
}
