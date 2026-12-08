#!/usr/bin/env bash
# Showcase still: adds a black bottom bar with "Claude Opus 5.5 · Claude Code" (NotoSans-Bold, white).
# usage: tools/showcase.sh <in.png> <out.png>   (bar height and font size scale with image width)
set -euo pipefail
[ $# -eq 2 ] || { echo "usage: $0 <in.png> <out.png>"; exit 1; }
W=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$1")
FS=$(( W / 18 < 40 ? 40 : W / 18 )); BAR=$(( FS * 2 ))
TXT=$(mktemp); trap 'rm -f "$TXT"' EXIT; printf '%s' 'Claude Opus 5.5 · Claude Code' > "$TXT"
mkdir -p "$(dirname "$2")"
ffmpeg -y -loglevel error -i "$1" -vf "pad=iw:ih+$BAR:0:0:black,drawtext=fontfile=/usr/share/fonts/noto/NotoSans-Bold.ttf:textfile=$TXT:fontsize=$FS:fontcolor=white:x=(w-text_w)/2:y=h-$BAR+($BAR-text_h)/2" -frames:v 1 -update 1 "$2"
echo "$2"
