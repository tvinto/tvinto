# The VIDAA setup program

`Tvinto-na-TV.exe`: for someone with a Hisense (VIDAA) television and a Windows
computer, on their own, in another town. They open it, paste their M3U link,
type the PIN the television shows, and the television has a Tvinto tile. The
page is in Croatian.

1. It asks the provider, from the computer, whether a web page may read it
   (CORS). If not, Tvinto cannot work on such a television, and it stops there.
2. It finds the television, pairs by PIN and adds the tile, with
   [Sidee](https://github.com/mamsxiii/Sidee)'s own code (MIT), fetched by
   `build.py` at a pinned checksum.
3. The tile opens the published VIDAA build with the subscription after the
   `#`, so it goes to the television and nowhere else.

A failure shows a line to copy, with the set's model and a code, never the
subscription or an address. Nothing is installed or left behind.

The workflow "VIDAA setup program" builds it on Windows, runs it against
`fake_tv.py` and keeps the exe as an artifact. The stand-in cannot say whether
a real set agrees: Sidee's code has paired one here (55A6K, VIDAA U9).
