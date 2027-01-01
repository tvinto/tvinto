package app.tvinto.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;

import androidx.annotation.Nullable;

import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Where a film or an episode had got to, kept while it plays.
 *
 * The position used to reach the watch history only when the player closed,
 * so a crash, a power cut or Android killing the app while the television sat
 * in standby lost the whole of that viewing (27 October). Two
 * things now happen every time a player reports its position:
 *
 * - it is written on the device, with the item it belongs to, so the next
 *   launch can save a viewing that never closed (`take`);
 * - once a minute it is sent to the web app, which saves it and syncs it as
 *   it would at the end. Sent and not waited on: the page behind the player is
 *   slowed to a crawl (CLAUDE.md), and nothing in playback may depend on it.
 *   Often it does not run at all: on the TV emulator a page timer ran 0
 *   times in 75 s behind the player, and no send was saved for six minutes
 *   (28 November). What is written on the device is what counts.
 *
 * Only when the web app asked (`reportProgress`), which it does for films and
 * episodes and never for a live channel, whose position means nothing.
 */
final class PlaybackCheckpoint {

    private static final String STORE = "playback_checkpoint";
    private static final long SEND_EVERY_MS = 60_000L;

    private static volatile boolean reporting = false;
    private static volatile long lastSentAt = 0L;
    /** Whether the web app opened a player in this process. See `begun`. */
    private static volatile boolean begun = false;

    private PlaybackCheckpoint() {}

    /** A new play: whether this one reports, and nothing sent for it yet. */
    static void begin(boolean report) {
        reporting = report;
        begun = true;
        lastSentAt = SystemClock.elapsedRealtime();
    }

    /**
     * Whether a player screen being created was opened by this process.
     *
     * Not when Android brings a player back after killing the app under it (a
     * television in standby, 28 November): it would play from where the
     * viewing began, report nowhere, and hand its result to a web app that is
     * no longer waiting. Such a player closes at once, and the next launch
     * saves where the viewing had got to (`take`).
     */
    static boolean begun() {
        return begun;
    }

    /** The player is at this point of the item on screen. */
    static void reached(Context context, long positionSeconds, long durationSeconds) {
        String itemId = PlaybackReports.currentItem();
        if (!reporting || itemId == null || itemId.isEmpty() || durationSeconds <= 0 || positionSeconds <= 0) {
            return;
        }
        PlaybackReports.PlaybackReport held = PlaybackReports.held();
        long at = held != null && held.errorCode == null ? held.at : System.currentTimeMillis();

        context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
            .edit()
            .putString("itemId", itemId)
            .putLong("positionSeconds", positionSeconds)
            .putLong("durationSeconds", durationSeconds)
            .putLong("at", at)
            .apply();

        long now = SystemClock.elapsedRealtime();
        if (now - lastSentAt >= SEND_EVERY_MS) {
            lastSentAt = now;
            NativePlayerPlugin.emit("progress", progress(itemId, positionSeconds, durationSeconds, at));
        }
    }

    /** Dated, as a frozen page reads it only once it runs again. */
    private static JSObject progress(String itemId, long positionSeconds, long durationSeconds, long at) {
        JSObject data = new JSObject();
        data.put("itemId", itemId);
        data.put("positionSeconds", positionSeconds);
        data.put("durationSeconds", durationSeconds);
        data.put("at", at);
        return data;
    }

    /**
     * The player is closing, by Back or because nobody can see it: a tablet
     * locked, Home, the television off. Android hands the page the player's result only when
     * the app is in front again, so the position stayed on this device until
     * then, and the television went on from an older one (1 January). After
     * Back it comes a moment later, which locking the tablet can forestall.
     * Sent at once instead, with the page woken to save and sync it. On the main thread.
     */
    static void closing() {
        PlaybackReports.PlaybackReport held = PlaybackReports.held();
        if (!reporting || held == null || held.errorCode != null || held.itemId == null || held.itemId.isEmpty()
            || held.durationSeconds <= 0 || held.positionSeconds <= 0) {
            return;
        }
        NativePlayerPlugin.ask("progress", progress(held.itemId, held.positionSeconds, held.durationSeconds, held.at));
    }

    /**
     * An episode the player went on from by itself, as it told the web app
     * (`episodeChanged`). Kept as well: the page behind the player may not run
     * before the app is killed, and the episode watched to its credits would
     * then never count as watched.
     */
    static void left(Context context, JSObject episode) {
        if (!reporting) {
            return;
        }
        SharedPreferences store = context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
        JSONArray left;
        try {
            left = new JSONArray(store.getString("left", "[]"));
            left.put(new JSONObject(episode.toString()));
        } catch (JSONException unreadable) {
            return;
        }
        store.edit().putString("left", left.toString()).apply();
    }

    /** The player closed and its result reached the web app: nothing is left to save. */
    static void finished(Context context) {
        reporting = false;
        context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().clear().apply();
    }

    /** A viewing that never closed, once, or null. */
    @Nullable
    static JSObject take(Context context) {
        SharedPreferences store = context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
        String itemId = store.getString("itemId", null);
        String left = store.getString("left", null);
        if (itemId == null && left == null) {
            return null;
        }
        JSObject held = new JSObject();
        held.put("itemId", itemId);
        try {
            held.put("left", new JSONArray(left == null ? "[]" : left));
        } catch (JSONException unreadable) {
            // The one in progress is still worth saving.
        }
        held.put("positionSeconds", store.getLong("positionSeconds", 0L));
        held.put("durationSeconds", store.getLong("durationSeconds", 0L));
        held.put("at", store.getLong("at", 0L));
        store.edit().clear().apply();
        return held;
    }
}
