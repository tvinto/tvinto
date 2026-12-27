package app.tvinto.player;

import java.util.HashMap;
import java.util.Map;

/**
 * Where a live channel's playlist is asked for, when the provider answers with
 * a redirect to a new address each time.
 *
 * A channel's playlist is asked for again every few seconds. Media3 repeats
 * the address it holds: a master playlist's variant is redirected afresh each
 * time, which a provider that counts every address it gives out soon refuses,
 * and a plain playlist is only ever asked for where the first redirect led,
 * which goes on after that address has run out. Both end in HTTP 509 on a
 * channel that was playing well (27 December). So the address a redirect gave
 * is kept to while it answers, and the one it came from is asked again, once,
 * when it does not.
 *
 * Only addresses in, addresses out: PlaylistDataSource makes the requests, on
 * more than one thread.
 */
final class PlaylistAddresses {

    /** Where each address led last. */
    private final Map<String, String> ledTo = new HashMap<>();
    /** Which address each redirect came from. */
    private final Map<String, String> cameFrom = new HashMap<>();

    /** The address to ask for this playlist at now. */
    synchronized String addressFor(String asked) {
        String original = originalOf(asked);
        return ledTo.getOrDefault(original, original);
    }

    /** The address a playlist was first asked for at, before any redirect. */
    synchronized String originalOf(String asked) {
        return cameFrom.getOrDefault(asked, asked);
    }

    /** This playlist was answered, from this address in the end. */
    synchronized void answered(String asked, String from) {
        String original = originalOf(asked);
        if (original.equals(from)) {
            ledTo.remove(original);
            return;
        }
        ledTo.put(original, from);
        cameFrom.put(from, original);
    }

    /**
     * This playlist was not answered: the next is asked for at its original
     * address. True when that is another address, so worth asking at once.
     */
    synchronized boolean failed(String asked) {
        return ledTo.remove(originalOf(asked)) != null;
    }

    /** The channel is opened from the beginning. */
    synchronized void clear() {
        ledTo.clear();
        cameFrom.clear();
    }
}
