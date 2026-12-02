"""Build and launch the local Little Knights webcam playground."""
import argparse
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import subprocess
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "tools" / "pose_playground"
OUT = ROOT / "build" / "pose-playground"
MODEL = ROOT / "android" / "app" / "src" / "main" / "assets" / "pose_landmarker_lite.task"
VERSION = "0.10.21"


def executable(name):
    path = shutil.which(name)
    if not path:
        raise SystemExit(f"{name} is not on PATH. Install it (Dart comes with Flutter).")
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()
    if not MODEL.is_file():
        raise SystemExit(f"Missing versioned pose model: {MODEL}")
    OUT.mkdir(parents=True, exist_ok=True)
    dart = executable("dart")
    subprocess.run([dart, "compile", "js", "-O2", "-o", str(OUT / "bridge.js"),
                    str(SOURCE / "bridge.dart")], cwd=ROOT, check=True)
    package = OUT / "node_modules" / "@mediapipe" / "tasks-vision"
    marker = OUT / "mediapipe-version.txt"
    if not (package / "vision_bundle.mjs").is_file() or not (package / "wasm").is_dir() or not marker.is_file() or marker.read_text().strip() != VERSION:
        subprocess.run([executable("npm"), "install", "--prefix", str(OUT),
                        "--no-save", "--no-audit", "--no-fund", "--package-lock=false",
                        f"@mediapipe/tasks-vision@{VERSION}"], cwd=ROOT, check=True)
        marker.write_text(VERSION)
    shutil.copy2(SOURCE / "index.html", OUT / "index.html")
    shutil.copy2(MODEL, OUT / MODEL.name)
    handler = functools.partial(SimpleHTTPRequestHandler, directory=str(OUT))
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"Pose playground: {url} (Ctrl+C to stop)", flush=True)
        if not args.no_open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
