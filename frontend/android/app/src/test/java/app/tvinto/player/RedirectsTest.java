package app.tvinto.player;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.MalformedURLException;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import org.junit.Test;

public class RedirectsTest {
    @Test
    public void followsARedirectToTheOtherProtocol() throws MalformedURLException {
        assertEquals("https://cdn.example/live/1.m3u8", Redirects.target("http://p.example/live/a/b/1.m3u8", 302, "https://cdn.example/live/1.m3u8"));
        assertEquals("http://p.example:8080/x.ts", Redirects.target("https://p.example/live/1.ts", 301, "http://p.example:8080/x.ts"));
    }

    @Test
    public void resolvesARelativeLocation() throws MalformedURLException {
        assertEquals("http://p.example/hls/2/index.m3u8", Redirects.target("http://p.example/live/a/b/1.m3u8", 307, "/hls/2/index.m3u8"));
    }

    @Test
    public void isNoRedirectForOtherAnswers() throws MalformedURLException {
        assertNull(Redirects.target("http://p.example/1.ts", 200, "https://elsewhere/"));
        assertNull(Redirects.target("http://p.example/1.ts", 302, null));
    }

    @Test(expected = MalformedURLException.class)
    public void refusesAnythingButTheWeb() throws MalformedURLException {
        Redirects.target("http://p.example/1.ts", 302, "file:///data/data/app.tvinto/x");
    }

    @Test
    public void opensWhereTheRedirectsEnd() throws IOException {
        try (ServerSocket end = answering(String.join(CRLF, "HTTP/1.1 200 OK", "Content-Length: 2", "Connection: close", "", "ok"))) {
            String location = "http://127.0.0.1:" + end.getLocalPort() + "/stream.ts";
            try (ServerSocket start = answering(String.join(CRLF, "HTTP/1.1 302 Found", "Location: " + location, "Content-Length: 0", "Connection: close", "", ""))) {
                int[] hops = {0};
                HttpURLConnection open = Redirects.open("http://127.0.0.1:" + start.getLocalPort() + "/live/1.ts", c -> hops[0]++);
                assertEquals(200, open.getResponseCode());
                assertEquals(location, open.getURL().toString());
                assertEquals(2, hops[0]);
            }
        }
    }

    private static final String CRLF = "\r\n";

    /** A server on a free port that answers one request with this, word for word. */
    private static ServerSocket answering(String response) throws IOException {
        ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
        Thread thread = new Thread(() -> {
            try (Socket socket = server.accept()) {
                BufferedReader request = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII));
                String line;
                while ((line = request.readLine()) != null && !line.isEmpty()) {
                    // The request's headers, read and ignored.
                }
                OutputStream out = socket.getOutputStream();
                out.write(response.getBytes(StandardCharsets.US_ASCII));
                out.flush();
            } catch (IOException ignored) {
                // The test fails on what it reads instead.
            }
        });
        thread.setDaemon(true);
        thread.start();
        return server;
    }
}
