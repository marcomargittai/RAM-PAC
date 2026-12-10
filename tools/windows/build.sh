#!/usr/bin/env bash
# Builds PAC-RAM.exe: the whole game in one Windows program, for the arcade
# cabinet (Windows 10, Playnite). Run from the repo root.
set -euo pipefail
cd "$(dirname "$0")/../.."
npm run build
rm -rf tools/windows/game
cp -r dist tools/windows/game
cd tools/windows
[ -f go.mod ] || go mod init pacram >/dev/null 2>&1
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -H windowsgui" -o ../../release/PAC-RAM.exe .
rm -rf game
echo "built release/PAC-RAM.exe"
