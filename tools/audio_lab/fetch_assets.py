"""Download the human recordings that tools/audio_lab/compose/crowd.py edits into the game's
tennis crowd and host assets. Only needed to re-edit them; the edited files are committed.

Run from the repository root:
  python tools/audio_lab/fetch_assets.py <download-dir>
then:
  python tools/audio_lab/compose/crowd.py --src <download-dir>/freesound --voice <download-dir>/announcer

Rights for every file are recorded in docs/audio/ASSET_REGISTER.md. Re-check each source page
before refreshing: a licence can change. Downloads are data only; nothing here is executed.
"""
from pathlib import Path
from urllib.request import Request, urlopen
import io
import sys
import zipfile

UA = {"User-Agent": "Mozilla/5.0 (audio asset fetch)"}
# Freesound id -> HQ preview (CC0 sources; see the asset register for titles and authors).
FREESOUND = {
    "114052": "114/114052_190760", "479967": "479/479967_2524442", "241985": "241/241985_2413649",
    "764255": "764/764255_11744683", "365132": "365/365132_3279490", "764274": "764/764274_11744683",
    "445284": "445/445284_8344667", "764259": "764/764259_11744683", "135191": "135/135191_295016",
    "735578": "735/735578_574204", "264499": "264/264499_3890365", "764320": "764/764320_11744683",
    "124996": "124/124996_687791", "452483": "452/452483_612689",
}
# WinterWalrus announcer packs, voiced by Aimee Smith, CC BY 4.0.
ANNOUNCER = {
    "Sports": "https://opengameart.org/sites/default/files/Sports.zip",
    "General": "https://opengameart.org/sites/default/files/General.zip",
}


def get(url):
    return urlopen(Request(url, headers=UA), timeout=60).read()


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    root = Path(sys.argv[1]).resolve()
    fs = root / "freesound"
    fs.mkdir(parents=True, exist_ok=True)
    for sid, path in FREESOUND.items():
        (fs / f"{sid}.mp3").write_bytes(get(f"https://cdn.freesound.org/previews/{path}-hq.mp3"))
    voice = root / "announcer"
    for name, url in ANNOUNCER.items():
        archive = zipfile.ZipFile(io.BytesIO(get(url)))
        for member in archive.namelist():
            target = (voice / member).resolve()
            # Extract only WAV and licence text files, and never outside the target folder.
            if voice.resolve() in target.parents and member.lower().endswith((".wav", ".txt")):
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.read(member))
    print(f"Fetched {len(FREESOUND)} Freesound previews and {len(ANNOUNCER)} announcer packs into {root}")


if __name__ == "__main__":
    main()
