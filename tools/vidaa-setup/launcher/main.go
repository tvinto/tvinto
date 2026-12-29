//go:build windows

// The one file a person downloads. It holds payload.zip (Python, Sidee and the
// program itself, put together by build.py), unpacks it into a folder of its
// own under the temporary folder, runs it without a console window and removes
// the folder afterwards. Nothing is installed.
package main

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

//go:embed payload.zip
var payload []byte

const createNoWindow = 0x08000000

func main() {
	if err := run(); err != nil {
		say("Program se nije mogao pokrenuti. Pošalji Mariju ovu poruku:\n\n" + err.Error())
		os.Exit(1)
	}
}

func run() error {
	folder, err := os.MkdirTemp("", "tvinto-za-tv-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(folder)
	if err := unpack(folder); err != nil {
		return err
	}
	// -I: nothing from the person's own Python, if there is one.
	program := exec.Command(filepath.Join(folder, "python", "python.exe"), "-I", "-B", filepath.Join(folder, "app", "app.py"))
	program.Dir = folder
	program.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
	var said bytes.Buffer
	program.Stderr = &said
	if err := program.Run(); err != nil {
		text := said.String()
		if len(text) > 600 {
			text = text[len(text)-600:]
		}
		return errors.New(err.Error() + "\n" + text)
	}
	return nil
}

func unpack(folder string) error {
	archive, err := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
	if err != nil {
		return err
	}
	for _, entry := range archive.File {
		if !filepath.IsLocal(entry.Name) {
			return errors.New("odd name in the payload")
		}
		if entry.FileInfo().IsDir() {
			continue
		}
		target := filepath.Join(folder, filepath.FromSlash(entry.Name))
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			return err
		}
		if err := write(entry, target); err != nil {
			return err
		}
	}
	return nil
}

func write(entry *zip.File, target string) error {
	from, err := entry.Open()
	if err != nil {
		return err
	}
	defer from.Close()
	to, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if _, err := io.Copy(to, from); err != nil {
		to.Close()
		return err
	}
	return to.Close()
}

func say(text string) {
	words, _ := syscall.UTF16PtrFromString(text)
	title, _ := syscall.UTF16PtrFromString("Tvinto na Hisense TV")
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(words)), uintptr(unsafe.Pointer(title)), 0x10)
}
