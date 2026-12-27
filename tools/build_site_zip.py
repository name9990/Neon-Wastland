#!/usr/bin/env python3
"""Package the surviv.io sound browser into a self-contained ZIP.

Layout inside surviv-sound-browser.zip:
  index.html        - the sound browser page
  serve.py          - standalone server (python3 serve.py -> http://localhost:8000)
  README.txt        - how to run
  data/*.json       - sound manifests + weapon stats (guns, bullets, gear, melee, ...)
  sounds/*.mp3      - all 422 mp3 files, FLAT (no subfolders)

Run: python3 tools/build_site_zip.py
"""
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "surviv-sound-browser.zip"

SERVE_PY = '''#!/usr/bin/env python3
"""Standalone server for the surviv.io sound browser.
Run: python3 serve.py [port]   (default 8000) then open http://localhost:8000
"""
import os
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RANGE_RE = re.compile(r"bytes=(\\d*)-(\\d*)")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if self.path in ("", "/"):
            self.send_response(302)
            self.send_header("Location", "/index.html")
            self.end_headers()
            return
        range_header = self.headers.get("Range")
        if range_header:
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


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"open http://localhost:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
'''

README_TXT = """surviv.io Sound Browser
========================

Все звуки игры surviv.io: 422 mp3 + веб-плеер с поиском, фильтрами и скачиванием.
В архиве также лежат параметры оружия (урон, скорострельность, патроны).

Как запустить:
1. Распакуйте архив.
2. Нужен Python 3.
3. В папке с index.html выполните:
       python3 serve.py
4. Откройте в браузере: http://localhost:8000

МУЗЫКА (самое интересное):
  sounds/menu_music_01.mp3   главная тема (главное меню)
  sounds/piano_music_01.mp3  пианино (фон меню)
  sounds/club_music_01.mp3   музыка клуба
  sounds/club_music_02.mp3   музыка клуба (вторая)
  Полный список треков: data/music.json

ОРУЖИЕ (параметры):
  data/guns.json        все 67 стволов: damage, fireRate, dps, mag, reloadTime...
  data/bullets.json     60 типов пуль: speed, damageMult, obstacleDamage...
  data/melee.json       18 ближнего боя
  data/gear.json         31 броя/шлем/рюкзак
  data/throwables.json   13 гранат
  data/explosions.json   18 взрывов
  data/player_stats.json HP, скорость передвижения, лечение

Клик по строке - воспроизведение, кнопка - скачать mp3.
"""

PAGE = (ROOT / "sounds-browser" / "index.html").read_text(encoding="utf-8")

# Extra JSON shipped into the archive (weapons etc.)
WEAPON_FILES = ["guns", "bullets", "melee", "gear", "throwables", "explosions", "player_stats"]


def main():
    manifest = json.loads((ROOT / "data" / "sounds_manifest.json").read_text(encoding="utf-8"))
    music = {k: v for k, v in manifest.items() if "music" in k or "club" in k or "piano_music" in k}

    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("surviv-sound-browser/index.html", PAGE)
        z.writestr("surviv-sound-browser/serve.py", SERVE_PY)
        z.writestr("surviv-sound-browser/README.txt", README_TXT)
        z.writestr("surviv-sound-browser/data/music.json", json.dumps(music, indent=2, ensure_ascii=False))
        for f in sorted((ROOT / "data").glob("sounds_*.json")):
            z.write(f, f"surviv-sound-browser/data/{f.name}")
        for name in WEAPON_FILES:
            f = ROOT / "data" / f"{name}.json"
            if f.exists():
                z.write(f, f"surviv-sound-browser/data/{f.name}")
        for f in sorted((ROOT / "sounds").rglob("*.mp3")):
            z.write(f, f"surviv-sound-browser/sounds/{f.name}")
    size = OUT.stat().st_size / 1024 / 1024
    with zipfile.ZipFile(OUT) as z:
        n = len(z.namelist())
    print(f"wrote {OUT.name} ({size:.1f} MB), {n} files | sounds={len(manifest)}, music={len(music)}")


if __name__ == "__main__":
    main()
