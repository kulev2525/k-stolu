#!/usr/bin/env bash
# Run from the repository root on the same Linux/Python target as production.
set -euo pipefail

revision=$(git rev-parse HEAD)
test "$revision" = "${GITHUB_SHA:-$revision}"
test -f frontend/dist/index.html
bundle=$(mktemp -d)
trap 'rm -rf -- "$bundle"' EXIT
git archive HEAD backend/main.py backend/plan_api.py backend/domain backend/requirements.txt recipes/catalog.yaml | tar -xf - -C "$bundle"
mkdir "$bundle/frontend"
cp -R frontend/dist "$bundle/frontend/"
printf '%s\n' "$revision" > "$bundle/REVISION"
python -m pip download --only-binary=:all: --dest "$bundle/wheels" -r "$bundle/backend/requirements.txt"
tar -czf release.tar.gz -C "$bundle" REVISION backend recipes frontend wheels
sha256sum release.tar.gz
