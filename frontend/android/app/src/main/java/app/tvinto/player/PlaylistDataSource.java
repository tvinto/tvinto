package app.tvinto.player;

import android.net.Uri;

import androidx.annotation.Nullable;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.TransferListener;

import java.io.IOException;
import java.util.List;
import java.util.Map;

/**
 * Media3's requests, with an HLS playlist's sent where PlaylistAddresses says.
 * Everything else -- the pieces, a film -- passes through untouched.
 */
final class PlaylistDataSource implements DataSource {

    private final DataSource upstream;
    private final PlaylistAddresses addresses;

    PlaylistDataSource(DataSource upstream, PlaylistAddresses addresses) {
        this.upstream = upstream;
        this.addresses = addresses;
    }

    @Override
    public long open(DataSpec request) throws IOException {
        String asked = request.uri.toString();
        if (!isPlaylist(addresses.originalOf(asked))) {
            return upstream.open(request);
        }
        try {
            return open(request, asked);
        } catch (HttpDataSource.InvalidResponseCodeException refused) {
            if (!addresses.failed(asked)) {
                throw refused;
            }
            android.util.Log.i("TvintoPlayer", "The playlist's redirect ended (HTTP " + refused.responseCode + "); asking the channel's own address");
            upstream.close();
            return open(request, asked);
        } catch (IOException unreachable) {
            addresses.failed(asked);
            throw unreachable;
        }
    }

    private long open(DataSpec request, String asked) throws IOException {
        long length = upstream.open(request.withUri(Uri.parse(addresses.addressFor(asked))));
        Uri from = upstream.getUri();
        if (from != null) {
            addresses.answered(asked, from.toString());
        }
        return length;
    }

    static boolean isPlaylist(String address) {
        int end = address.indexOf('?');
        String path = (end < 0 ? address : address.substring(0, end)).toLowerCase(java.util.Locale.ROOT);
        return path.startsWith("http") && (path.endsWith(".m3u8") || path.endsWith(".m3u"));
    }

    @Override
    public int read(byte[] buffer, int offset, int length) throws IOException {
        return upstream.read(buffer, offset, length);
    }

    @Nullable
    @Override
    public Uri getUri() {
        return upstream.getUri();
    }

    @Override
    public Map<String, List<String>> getResponseHeaders() {
        return upstream.getResponseHeaders();
    }

    @Override
    public void addTransferListener(TransferListener listener) {
        upstream.addTransferListener(listener);
    }

    @Override
    public void close() throws IOException {
        upstream.close();
    }
}
