// Serves the VIDAA build (the "tvinto" folder beside this program) over plain
// http on the home network, for trying it on a television before it has an
// address of its own on the internet. Nothing is relayed: the television talks
// to the provider itself.
//
// It also keeps, in "podaci" beside itself, what tile.html was told on this
// computer (the tiles' addresses, the PIN on the television) and what test.html
// found on the television, for tile.py and for whoever is helping. The
// addresses hold the subscription's password: they are never printed.
//
//	GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o tvinto-tv.exe .
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

const port = "8099"

// kept is where each address may write, and whether only this computer may.
var kept = map[string]struct {
	file      string
	localOnly bool
}{
	"/keep/tiles":  {"adrese.json", true},
	"/keep/pin":    {"pin.json", true},
	"/keep/result": {"rezultat.json", false},
}

// keep writes one JSON body down. From another page's script it is refused:
// a browser asks before sending JSON across addresses, and is not answered.
func keep(data string, w http.ResponseWriter, r *http.Request) {
	place, known := kept[r.URL.Path]
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	name, _, err := net.SplitHostPort(r.Host)
	switch {
	case !known || r.Method != http.MethodPost || r.Header.Get("Content-Type") != "application/json":
		http.Error(w, "", http.StatusBadRequest)
		return
	case place.localOnly && (!net.ParseIP(host).IsLoopback() || err != nil || name != "localhost"):
		http.Error(w, "", http.StatusForbidden)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil || !json.Valid(body) {
		http.Error(w, "", http.StatusBadRequest)
		return
	}
	if err := os.WriteFile(filepath.Join(data, place.file), body, 0o600); err != nil {
		http.Error(w, "", http.StatusInternalServerError)
		return
	}
	fmt.Println("Spremljeno: " + place.file)
	w.WriteHeader(http.StatusNoContent)
}

func main() {
	self, _ := os.Executable()
	root := filepath.Join(filepath.Dir(self), "tvinto")
	if len(os.Args) > 1 {
		root = os.Args[1]
	}
	if _, err := os.Stat(filepath.Join(root, "index.html")); err != nil {
		stopped("Nema mape \"tvinto\" pokraj programa. Prvo raspakiraj cijeli zip (Izdvoji sve).")
	}
	// Windows takes these from its registry, where another program may have changed them.
	for ending, kind := range map[string]string{".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8"} {
		_ = mime.AddExtensionType(ending, kind)
	}

	listener, err := net.Listen("tcp4", ":"+port)
	if err != nil {
		stopped("Program je vec pokrenut ili je vrata " + port + " zauzeo drugi program.")
	}
	address := "http://" + homeAddress() + ":" + port + "/"
	fmt.Println("Tvinto za TV radi na:  " + address)
	fmt.Println("Ostavi ovaj prozor otvoren dok testiras. Ako Windows pita za mrezu, odaberi Dopusti.")
	data := filepath.Join(filepath.Dir(self), "podaci")
	if err := os.MkdirAll(data, 0o700); err != nil {
		stopped("Ne mogu napraviti mapu podaci pokraj programa.")
	}
	// The page needs this address for the television; it is itself opened as localhost.
	openPage("http://localhost:" + port + "/tile.html?tv=" + url.QueryEscape(address))

	files := http.FileServer(http.Dir(root))
	stopped(http.Serve(listener, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/keep/") {
			keep(data, w, r)
			return
		}
		// An address of the app's own, such as /tv, is the app.
		name := filepath.Join(root, filepath.FromSlash(filepath.Clean("/"+r.URL.Path)))
		if _, err := os.Stat(name); err != nil && !strings.Contains(filepath.Base(r.URL.Path), ".") {
			r.URL.Path = "/"
		}
		w.Header().Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	})).Error())
}

// homeAddress is this computer's address on the network it reaches the
// internet by. Nothing is sent: a UDP "connection" only picks the route.
func homeAddress() string {
	connection, err := net.Dial("udp4", "192.0.2.1:9")
	if err != nil {
		return "localhost"
	}
	defer connection.Close()
	return connection.LocalAddr().(*net.UDPAddr).IP.String()
}

func openPage(address string) {
	if runtime.GOOS == "windows" {
		_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", address).Start()
	}
}

func stopped(why string) {
	fmt.Println(why)
	fmt.Println("Pritisni Enter za izlaz.")
	_, _ = fmt.Scanln()
	os.Exit(1)
}
