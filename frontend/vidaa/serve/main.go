// Serves the VIDAA build (the "tvinto" folder beside this program) over plain
// http on the home network, for trying it on a television before it has an
// address of its own on the internet. Files only: nothing is relayed, and the
// television talks to the provider itself.
//
//	GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o tvinto-tv.exe .
package main

import (
	"fmt"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

const port = "8099"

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
	openPage(address + "tile.html")

	files := http.FileServer(http.Dir(root))
	stopped(http.Serve(listener, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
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
