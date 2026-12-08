# Builds the starting library for the public Trace server: deploy/seed.tar.gz, which the server image unpacks onto
# its storage volume the first time it starts. It also copies the OCR models into deploy/ocr-models for the image.
# It keeps the art databases and only the reports you name; everything else from this computer stays here:
# other traces, their uploads, search history, cached analyses and any path that names this computer.
# Photos and drawings are re-saved upright without camera, location or text metadata.
#
# Usage: <python with Pillow> scripts/deploy/make_seed.py <report id> [more ids]
import hashlib
import json
import pathlib
import shutil
import sqlite3
import subprocess
import sys
import tarfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / 'data'
OUT = ROOT / 'deploy' / 'seed'
ARCHIVE = ROOT / 'deploy' / 'seed.tar.gz'
MODELS = ROOT / '.runtime' / 'python-packages' / 'rapidocr' / 'models'
IMAGE_TOOL = ROOT / 'recognition' / 'image_tool.py'
# Read-only reference data the server and the recognition engine need. Big source dumps (MoMA, design collections)
# are already inside trace.sqlite, so they stay behind.
FILES = ['catalog.json', 'reference-catalog.json', 'imported-catalog.json', 'terms.json', 'source-registry.json',
         'knowledge-seed.json', 'component-profiles.json', 'sensor-profiles.json', 'technique-profiles.json',
         'recognition-index.npz']
FOLDERS = ['catalog-images']

wanted = sys.argv[1:]
if not wanted:
    raise SystemExit('Name the reports to include: make_seed.py <report id> [more ids]')

if OUT.exists():
    shutil.rmtree(OUT)
(OUT / 'uploads').mkdir(parents=True)
(OUT / 'derived' / 'illustrations').mkdir(parents=True)

# A consistent copy of the live database, even while Trace is running.
source = sqlite3.connect(f'file:{DATA / "trace.sqlite"}?mode=ro', uri=True)
db_path = OUT / 'trace.sqlite'
target = sqlite3.connect(db_path)
source.backup(target)
source.close()

ids = []
for prefix in wanted:
    found = [row[0] for row in target.execute('SELECT id FROM records WHERE id LIKE ?', (prefix + '%',))]
    if len(found) != 1:
        raise SystemExit(f'"{prefix}" matches {len(found)} reports; give more of the id.')
    ids += found

records = [json.loads(row[0]) for row in target.execute(f'SELECT data FROM records WHERE id IN ({",".join("?" * len(ids))})', ids)]
asset_ids = [asset['id'] for record in records for asset in record['assets']]
marks = lambda values: ','.join('?' * len(values)) or "''"

target.execute(f'DELETE FROM records WHERE id NOT IN ({marks(ids)})', ids)
target.execute(f'DELETE FROM illustrations WHERE record_id NOT IN ({marks(ids)})', ids)
target.execute(f'DELETE FROM assets WHERE id NOT IN ({marks(asset_ids)})', asset_ids)
# Cached analyses hold paths on this computer; the server works them out again when needed.
target.execute('UPDATE assets SET analysis=NULL')
target.execute('DELETE FROM analysis_requests')
target.execute('DELETE FROM remote_cache')  # results of online searches made here
target.execute("DELETE FROM vocabulary WHERE source='wikidata'")  # terms looked up here
target.execute("DELETE FROM meta WHERE key LIKE '%/Users/%' OR key LIKE 'knowledge-seed:%'")
# Collection images were recorded with their full path on this computer; keep only the folder and file name.
target.execute("UPDATE artworks SET local_image='catalog-images/' || replace(local_image, rtrim(local_image, replace(local_image, '/', '')), '') WHERE local_image LIKE '/%'")
for table in ('usage', 'record_creators'):
    target.execute(f'DROP TABLE IF EXISTS {table}')
target.commit()


def clean(source_file, destination, kind):
    subprocess.run([sys.executable, str(IMAGE_TOOL), 'clean', str(source_file), str(destination), kind], check=True)


# The kept uploads, previews and drawings, cleaned. Stored paths become plain relative ones.
for asset_id, kind, stored in list(target.execute(f'SELECT id, type, path FROM assets')):
    original = pathlib.Path(stored) if pathlib.Path(stored).is_absolute() else DATA / stored
    if not original.exists():
        original = DATA / 'uploads' / pathlib.Path(stored).name
    if not kind.startswith('image/'):
        raise SystemExit(f'{asset_id} is a {kind} file; only photos are cleaned for the public library.')
    fmt = 'png' if kind == 'image/png' else 'webp' if kind == 'image/webp' else 'jpeg'
    ext = {'png': '.png', 'webp': '.webp', 'jpeg': '.jpg'}[fmt]
    destination = OUT / 'uploads' / f'{asset_id}{ext}'
    clean(original, destination, fmt)
    data = destination.read_bytes()
    target.execute('UPDATE assets SET path=?, type=?, name=?, bytes=?, sha256=? WHERE id=?',
                   (f'uploads/{asset_id}{ext}', 'image/jpeg' if fmt == 'jpeg' else kind,
                    f'Photo{ext}', len(data), hashlib.sha256(data).hexdigest(), asset_id))
    preview = DATA / 'derived' / f'{asset_id}.jpg'
    if preview.exists():
        clean(preview, OUT / 'derived' / f'{asset_id}.jpg', 'jpeg')

for (data,) in target.execute('SELECT data FROM illustrations'):
    drawing = json.loads(data).get('file')
    if drawing and (DATA / 'derived' / 'illustrations' / drawing).exists():
        clean(DATA / 'derived' / 'illustrations' / drawing, OUT / 'derived' / 'illustrations' / drawing, 'png')

# Asset names inside the kept reports match the neutral names above.
for record in records:
    for asset in record['assets']:
        if asset['type'] not in ('image/png', 'image/webp'):
            asset['type'] = 'image/jpeg'
        ext = {'image/png': '.png', 'image/webp': '.webp'}.get(asset['type'], '.jpg')
        asset['name'] = f'Photo{ext}'
    target.execute('UPDATE records SET data=? WHERE id=?', (json.dumps(record, ensure_ascii=False), record['id']))
target.commit()
target.execute('VACUUM')
target.close()

for name in FILES:
    if (DATA / name).exists():
        shutil.copy2(DATA / name, OUT / name)
for name in FOLDERS:
    shutil.copytree(DATA / name, OUT / name)

# Nothing that names this computer or its owner may leave with the library.
check = sqlite3.connect(db_path)
leaks = []
for table, column in [('records', 'data'), ('assets', 'path'), ('illustrations', 'data'), ('meta', 'key'), ('profiles', 'data'), ('artworks', 'local_image'), ('artworks', 'data')]:
    for (value,) in check.execute(f'SELECT {column} FROM {table}'):
        if '/Users/' in str(value) or '@' in str(value) and table == 'profiles':
            leaks.append(f'{table}.{column}')
check.close()
if leaks:
    raise SystemExit(f'Stopped: computer paths remain in {sorted(set(leaks))}')

size = sum(f.stat().st_size for f in OUT.rglob('*') if f.is_file())
with tarfile.open(ARCHIVE, 'w:gz') as archive:
    for item in sorted(OUT.iterdir()):
        archive.add(item, arcname=item.name)
shutil.rmtree(OUT)

models = ROOT / 'deploy' / 'ocr-models'
if models.exists():
    shutil.rmtree(models)
shutil.copytree(MODELS, models)
print(f'Seed ready: {len(ids)} reports, {len(asset_ids)} photos, {size / 1048576:.0f} MB '
      f'({ARCHIVE.stat().st_size / 1048576:.0f} MB packed in {ARCHIVE.relative_to(ROOT)}); OCR models in {models.relative_to(ROOT)}')
