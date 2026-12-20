#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
project=${1:?Compose project name required}
[[ $project =~ ^[a-z][a-z0-9-]{0,47}$ ]]
docker build -t "$project-pdf:local" .
docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true \
 --tmpfs /tmp:rw,nosuid,nodev,noexec,size=64m --entrypoint python3 "$project-pdf:local" -B /app/test.py
dest=$(mktemp -d)
trap 'rm -rf -- "$dest"' EXIT
python3 -B sync.py "$project" "$dest"
python3 -B sync.py "$project" "$dest"
python3 - "$dest" <<'PY'
import json,sys
from pathlib import Path
root=Path(sys.argv[1])
state=json.loads((root/'.index.json').read_text())
if not all(state.values()) or {p.stem for p in root.glob('*.pdf')}!=set(state):
    sys.exit('Missing PDFs; check again when editing has stopped')
print('Temporary export verified:',len(state),'PDFs')
PY
