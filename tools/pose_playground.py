"""Build, watch and launch the local Little Knights webcam playground."""
import argparse
import functools
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "tools" / "pose_playground"
OUT = ROOT / "build" / "pose-playground"
MODEL = ROOT / "android" / "app" / "src" / "main" / "assets" / "pose_landmarker_lite.task"
VERSION = "0.10.21"


class ReloadState:
    def __init__(self, enabled):
        self.enabled = enabled
        self.lock = threading.Lock()
        self.revision = uuid.uuid4().hex
        self.status = "ready"

    def update(self, status, revision=None):
        with self.lock:
            self.status = status
            if revision is not None:
                self.revision = revision

    def snapshot(self):
        with self.lock:
            return {"enabled": self.enabled, "revision": self.revision, "status": self.status}


class PlaygroundHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, state, **kwargs):
        self.state = state
        super().__init__(*args, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def send_head(self):
        if "If-Modified-Since" in self.headers:
            del self.headers["If-Modified-Since"]
        return super().send_head()

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/__reload":
            payload = json.dumps(self.state.snapshot()).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        super().do_GET()

    def log_request(self, code="-", size="-"):
        if self.path.split("?", 1)[0] != "/__reload":
            super().log_request(code, size)


def executable(name):
    path = shutil.which(name)
    if not path:
        raise SystemExit(f"{name} is not on PATH. Install it (Dart comes with Flutter).")
    return path


def source_snapshot():
    """Only watch source inputs, never generated output or node_modules."""
    paths = {SOURCE / "index.html", SOURCE / "bridge.dart", MODEL}
    paths.update((ROOT / "lib").rglob("*.dart"))
    paths.update(SOURCE.rglob("*.dart"))
    result = {}
    for path in paths:
        try:
            stat = path.stat()
            result[path] = (stat.st_mtime_ns, stat.st_size)
        except FileNotFoundError:
            result[path] = None
    return result


def changed_paths(previous, current):
    return {path for path in previous.keys() | current.keys()
            if previous.get(path) != current.get(path)}


def publish(dart, state, *, compile_dart, copy_model):
    """Prepare all changed outputs before replacing the served files."""
    revision = uuid.uuid4().hex
    with tempfile.TemporaryDirectory(prefix=".reload-", dir=OUT) as directory:
        staging = Path(directory)
        if compile_dart:
            subprocess.run([dart, "compile", "js", "-O2", "-o", str(staging / "bridge.js"),
                            str(SOURCE / "bridge.dart")], cwd=ROOT, check=True)
        if copy_model:
            shutil.copy2(MODEL, staging / MODEL.name)
        html = (SOURCE / "index.html").read_text(encoding="utf-8")
        marker = 'name="playground-revision" content="development"'
        if marker not in html:
            raise ValueError("Missing playground revision marker in index.html")
        html = html.replace(marker, f'name="playground-revision" content="{revision}"', 1)
        (staging / "index.html").write_text(html, encoding="utf-8")
        if compile_dart:
            (staging / "bridge.js").replace(OUT / "bridge.js")
        if copy_model:
            (staging / MODEL.name).replace(OUT / MODEL.name)
        (staging / "index.html").replace(OUT / "index.html")
    state.update("ready", revision)


def watch(dart, state, stop, previous):
    pending = set()
    changed_at = 0.0
    while not stop.wait(0.4):
        current = source_snapshot()
        changes = changed_paths(previous, current)
        previous = current
        if changes:
            pending.update(changes)
            changed_at = time.monotonic()
        if not pending or time.monotonic() - changed_at < 0.5:
            continue
        paths = pending.copy()
        print("Changes detected: " + ", ".join(str(p.relative_to(ROOT)) for p in sorted(paths)), flush=True)
        state.update("building")
        try:
            publish(dart, state, compile_dart=any(p.suffix == ".dart" for p in paths),
                    copy_model=MODEL in paths)
        except (OSError, subprocess.CalledProcessError, ValueError) as exc:
            # Keep the last successful revision; retry on the next source edit.
            state.update("error")
            print(f"Reload failed; keeping last successful build: {exc}", flush=True)
            # Preserve failed inputs, including Dart, if the next edit is HTML-only.
            changed_at = float("inf")
        else:
            pending.difference_update(paths)
            print("Reload ready — browser will refresh automatically.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-open", action="store_true")
    parser.add_argument("--no-watch", action="store_true", help="Disable automatic rebuild/reload")
    args = parser.parse_args()
    if not MODEL.is_file():
        raise SystemExit(f"Missing versioned pose model: {MODEL}")
    OUT.mkdir(parents=True, exist_ok=True)
    dart = executable("dart")
    package = OUT / "node_modules" / "@mediapipe" / "tasks-vision"
    marker = OUT / "mediapipe-version.txt"
    if not (package / "vision_bundle.mjs").is_file() or not (package / "wasm").is_dir() or not marker.is_file() or marker.read_text().strip() != VERSION:
        subprocess.run([executable("npm"), "install", "--prefix", str(OUT),
                        "--no-save", "--no-audit", "--no-fund", "--package-lock=false",
                        f"@mediapipe/tasks-vision@{VERSION}"], cwd=ROOT, check=True)
        marker.write_text(VERSION)
    state = ReloadState(enabled=not args.no_watch)
    initial = source_snapshot()
    publish(dart, state, compile_dart=True, copy_model=True)
    handler = functools.partial(PlaygroundHandler, directory=str(OUT), state=state)
    stop = threading.Event()
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"Pose playground: {url} (Ctrl+C to stop)", flush=True)
        print("Auto-reload " + ("disabled" if args.no_watch else "enabled"), flush=True)
        worker = None
        if not args.no_watch:
            worker = threading.Thread(target=watch, args=(dart, state, stop, initial), daemon=True)
            worker.start()
        if not args.no_open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            stop.set()
            if worker:
                worker.join(timeout=1)


if __name__ == "__main__":
    main()
