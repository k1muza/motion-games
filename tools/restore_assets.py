import argparse
import hashlib
import json
from pathlib import Path
import shutil
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / 'tools/local-assets.json').read_text())
parser = argparse.ArgumentParser(description='Restore or verify local runtime assets.')
parser.add_argument('--projects-root', type=Path, default=ROOT.parent, help='Folder containing tennis and fight projects')
parser.add_argument('--legacy-root', type=Path, help='Previous tennis/native directory')
parser.add_argument('--download-model', action='store_true')
parser.add_argument('--check', action='store_true')
args = parser.parse_args()

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

missing = []
for entry in MANIFEST:
    target = ROOT / entry['path']
    if target.exists() and digest(target) == entry['sha256']:
        print('OK', entry['path'])
        continue
    if target.exists():
        print('HASH MISMATCH (not overwritten)', entry['path'])
        missing.append(entry['path'])
        continue
    if not args.check:
        source = args.legacy_root / entry['legacy_path'] if args.legacy_root and entry.get('legacy_path') else args.projects_root / entry['source_path']
        if source and source.is_file() and digest(source) == entry['sha256']:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
        elif args.download_model and entry.get('source_url'):
            with urllib.request.urlopen(entry['source_url'], timeout=60) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != entry['sha256']:
                raise RuntimeError('Downloaded model does not match pinned SHA-256')
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    if target.exists() and digest(target) == entry['sha256']:
        print('RESTORED', entry['path'])
    else:
        print('MISSING', entry['path'])
        missing.append(entry['path'])
if missing:
    raise SystemExit('Missing or invalid local runtime assets: ' + str(len(missing)))
