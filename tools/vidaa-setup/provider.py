"""Whether a television's page could use this subscription, asked from this computer.

Tvinto on a VIDAA television is a web page, so the provider has to answer with
`Access-Control-Allow-Origin`; an app on a phone never needs that. The answer is
the same from any computer, so it is known before the television is touched.
Nothing here puts the address, username or password in a message.
"""
import http.client
import json
import ssl
from urllib.parse import parse_qs, quote, urljoin, urlsplit

PAGE = "http://tvinto-tv.surge.sh"
AGENT = ("Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) "
         "Chrome/111.0.0.0 Safari/537.36")
SECONDS = 15
MOST_BYTES = 1 << 20


class Refused(Exception):
    """`kind` picks the page's words; `detail` is safe to show and pass on."""

    def __init__(self, kind, detail=""):
        super().__init__(kind)
        self.kind, self.detail = kind, detail


def from_link(link):
    """(server, username, password) from an M3U link of an Xtream provider."""
    try:
        url = urlsplit(link.strip())
        asked = parse_qs(url.query, keep_blank_values=True)
        user, password = asked["username"][0], asked["password"][0]
    except (ValueError, KeyError, IndexError):
        raise Refused("not_a_link") from None
    return clean(f"{url.scheme}://{url.netloc}", user, password)


def clean(server, user, password):
    server, user = server.strip().rstrip("/"), user.strip()
    if server and "://" not in server:
        server = "http://" + server
    try:
        url = urlsplit(server)
        url.port  # raises for a port that is not a number
        good = url.scheme in ("http", "https") and url.hostname and not url.username
    except ValueError:
        good = False
    if not good or not user or not password or any(c.isspace() for c in server):
        raise Refused("incomplete")
    return f"{url.scheme}://{url.netloc}{url.path}", user, password


def _origin(url):
    return url.scheme, url.hostname, url.port or (443 if url.scheme == "https" else 80)


def _get(address, origin):
    """One request, no redirects followed: (status, headers, body)."""
    url = urlsplit(address)
    make = http.client.HTTPSConnection if url.scheme == "https" else http.client.HTTPConnection
    connection = make(url.hostname, url.port, timeout=SECONDS)
    try:
        connection.request("GET", (url.path or "/") + ("?" + url.query if url.query else ""),
                           headers={"Origin": origin, "User-Agent": AGENT, "Accept": "*/*"})
        answer = connection.getresponse()
        return answer.status, answer.headers, answer.read(MOST_BYTES)
    finally:
        connection.close()


def check(server, user, password):
    """Returns nothing when the television's page may read this provider; raises Refused."""
    address = f"{server}/player_api.php?username={quote(user, safe='')}&password={quote(password, safe='')}"
    origin, readable = PAGE, True
    try:
        for _ in range(6):
            status, headers, body = _get(address, origin)
            # A browser wants the permission on every answer along the way.
            allowed = [value.strip() for value in headers.get_all("Access-Control-Allow-Origin") or []]
            readable = readable and len(allowed) == 1 and allowed[0] in ("*", origin)
            if status not in (301, 302, 303, 307, 308) or not headers.get("Location"):
                break
            following = urljoin(address, headers["Location"])
            if urlsplit(following).scheme not in ("http", "https"):
                raise Refused("odd_answer", "redirect")
            if _origin(urlsplit(following)) != _origin(urlsplit(address)):
                origin = "null"  # what a browser sends after a redirect to another address
            address = following
        else:
            raise Refused("odd_answer", "redirects")
    except ssl.SSLError:
        raise Refused("unreachable", "TLS") from None
    except (OSError, ValueError, http.client.HTTPException) as error:
        raise Refused("unreachable", type(error).__name__) from None

    try:
        info = json.loads(body)["user_info"]
        accepted = str(info.get("auth", "1")) != "0"
        state = str(info.get("status") or "Active")
    except (ValueError, KeyError, TypeError, AttributeError):
        if status in (401, 403):
            raise Refused("login", f"HTTP {status}") from None
        raise Refused("odd_answer", f"HTTP {status}") from None
    if not accepted:
        raise Refused("login")
    if state.lower() not in ("active", "trial"):
        raise Refused("inactive")
    if status != 200:
        raise Refused("odd_answer", f"HTTP {status}")
    if not readable:
        raise Refused("blocked", "CORS")
