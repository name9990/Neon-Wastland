#!/usr/bin/env python3
"""Static server for the surviv.io sound browser.

Serves the repo root; "/" redirects to /sounds-browser/.
Supports HTTP Range requests so audio playback/seeking works in all browsers.

Run: python3 tools/serve.py [port]   (default 8000)
"""
import os
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        # never cache the page/manifest so the preview always serves fresh content
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def do_GET(self):
        if self.path in ("", "/"):
            self.send_response(302)
            self.send_header("Location", "/sounds-browser/")
            self.end_headers()
            return
        # Range support for audio seeking
        range_header = self.headers.get("Range")
        if range_header and self.translate_path(self.path).startswith(str(ROOT)):
            m = RANGE_RE.match(range_header.strip())
            path = self.translate_path(self.path)
            if m and os.path.isfile(path):
                size = os.path.getsize(path)
                start = int(m.group(1)) if m.group(1) else 0
                end = int(m.group(2)) if m.group(2) else size - 1
                end = min(end, size - 1)
                if start > end or start >= size:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.end_headers()
                    return
                self.send_response(206)
                self.send_header("Content-Type", self.guess_type(path))
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                self.send_header("Content-Length", str(end - start + 1))
                self.end_headers()
                with open(path, "rb") as f:
                    f.seek(start)
                    self.wfile.write(f.read(end - start + 1))
                return
        super().do_GET()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"sound browser: http://0.0.0.0:{port}/ -> /sounds-browser/")
    server.serve_forever()


if __name__ == "__main__":
    main()
