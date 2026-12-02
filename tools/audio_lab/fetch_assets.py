"""Fetch the small, independently licensed voice samples used by the audio lab.

Run from the repository root: python tools/audio_lab/fetch_assets.py
The source ZIP is not retained. See docs/audio/ASSET_REGISTER.md.
"""
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import quote
import io
import json
import zipfile

ROOT = Path(__file__).resolve().parent
PACK = "https://kenney.nl/assets/voiceover-pack"
LINK = "https://kenney.nl/download-link/6173736574732f766f6963656f7665722d7061636b"
WANTED = ("ready", "go", "hurry_up", "congratulations", "you_win", "you_lose", "final_round")

def main():
    req = Request(LINK, headers={"Referer": PACK})
    signed = json.load(urlopen(req, timeout=25))["url"]
    archive = zipfile.ZipFile(io.BytesIO(urlopen(signed, timeout=50).read()))
    out = ROOT / "assets" / "voices"
    out.mkdir(parents=True, exist_ok=True)
    for speaker in ("Female", "Male"):
        for phrase in WANTED:
            src = f"{speaker}/{phrase}.ogg"
            (out / f"{speaker.lower()}-{phrase}.ogg").write_bytes(archive.read(src))
    (out / "KENNEY-LICENSE.txt").write_bytes(archive.read("License.txt"))
    for source_name, filename in (
        ("cheers_1.ogg", "cheers.ogg"),
        ("Well Done CCBY3.ogg", "applause.ogg"),
    ):
        source = "https://opengameart.org/sites/default/files/" + quote(source_name)
        (ROOT / "assets" / filename).write_bytes(urlopen(source, timeout=30).read())
    print(f"Extracted {len(WANTED) * 2} voice clips and 2 crowd clips to {ROOT / 'assets'}")

if __name__ == "__main__":
    main()
