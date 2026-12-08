#!/usr/bin/env bash
# Build the 60 s showcase mp4 (h264, yuv420p, 30 fps) with ffmpeg only.
# usage: tools/video.sh <W> <H> <clipDir> <out.mp4> <finalMinutes>
# Timeline: 10 s final clip | 2 s iter01 "this is first iteration" | 13 s slideshow of all iterNN.png |
#           5 s last iteration "last iteration (score NN)" | 30 s final clip.
# Every segment gets a black bottom bar: "Claude Opus 5.5 · N min" (Bold 40px) + "Claude Code · work time Xh Ym".
# Content is fitted (letterboxed on #cfe8f5) into W x (H-BAR) above the bar so nothing is covered.
# Iteration minutes = log.txt time - START (06:22). Short clips are looped to fill their segment.
set -euo pipefail
[ $# -eq 5 ] || { echo "usage: $0 <W> <H> <clipDir> <out.mp4> <finalMinutes>"; exit 1; }
W=$1 H=$2 CLIP=$3 OUT=$4 FINAL_MIN=$5
ROOT=$(cd "$(dirname "$0")/.." && pwd)
ITER="$ROOT/agent/iterations" LOG="$ROOT/agent/iterations/log.txt"
START=06:22 FPS=30 BAR=120 VH=$((H - 120)) BG=0xcfe8f5
BOLD=/usr/share/fonts/noto/NotoSans-Bold.ttf REG=/usr/share/fonts/noto/NotoSans-Regular.ttf
ENC=(-c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p -color_range tv -r $FPS)
TV="scale=out_range=tv:out_color_matrix=bt709,format=yuv420p"  # JPEG input is full-range; unify all segments to tv range
TMP=$(mktemp -d /tmp/video_XXXX); trap 'rm -rf "$TMP"' EXIT
T0=$(date +%s.%N)

tomin() { local h=${1%%:*} m=${1##*:}; echo $((10#$h * 60 + 10#$m)); }
elapsed() { # minutes since START for "HH:MM" (wraps past midnight)
  local d=$(( $(tomin "$1") - $(tomin $START) )); ((d < 0)) && d=$((d + 1440)); echo $d; }
logtime() { awk -v k="$1" '$1==k {print $2}' "$LOG" | tail -1; }   # iterNN -> HH:MM
WORK="Claude Code · work time $((FINAL_MIN / 60))h $((FINAL_MIN % 60))m"

# text via textfile= avoids drawtext escaping issues (':' '%' etc.)
tf() { local f; f=$(mktemp "$TMP/t_XXXXXX"); printf '%s' "$1" > "$f"; echo "$f"; }  # unique (called in subshells)
bar() { # $1 = minutes -> filter chain that pads the bottom bar and draws its two lines
  echo "pad=$W:$H:0:0:black,drawtext=fontfile=$BOLD:textfile=$(tf "Claude Opus 5.5 · $1 min"):fontsize=40:fontcolor=white:x=(w-text_w)/2:y=$VH+14,drawtext=fontfile=$REG:textfile=$(tf "$WORK"):fontsize=24:fontcolor=0xc8c8c8:x=(w-text_w)/2:y=$VH+76"; }
fit() { echo "scale=$W:$VH:force_original_aspect_ratio=decrease,pad=$W:$VH:(ow-iw)/2:(oh-ih)/2:color=$BG,setsar=1"; }
caption() { # centred caption band at the bottom of the picture (keeps the face and label visible)
  echo "drawbox=x=0:y=$((VH - 110)):w=$W:h=90:color=black@0.55:t=fill,drawtext=fontfile=$BOLD:textfile=$(tf "$1"):fontsize=52:fontcolor=white:x=(w-text_w)/2:y=$((VH - 96))"; }

SEGS=()
clip_seg() { # name frames minutes
  ffmpeg -y -loglevel error -loop 1 -framerate $FPS -i "$CLIP/f%05d.jpg" -frames:v "$2" -vf "$(fit),$(bar "$3"),$TV" "${ENC[@]}" "$TMP/$1.mp4"
  SEGS+=("$TMP/$1.mp4"); }
still_seg() { # name image frames minutes [extra filters]
  local vf="$(fit)"; [ -n "${5:-}" ] && vf="$vf,$5"
  ffmpeg -y -loglevel error -loop 1 -framerate $FPS -i "$2" -frames:v "$3" -vf "$vf,$(bar "$4"),$TV" "${ENC[@]}" "$TMP/$1.mp4"
  SEGS+=("$TMP/$1.mp4"); }

mapfile -t IMGS < <(ls "$ITER"/iter[0-9]*.png | sort -V)
[ ${#IMGS[@]} -gt 0 ] || { echo "no iterations in $ITER"; exit 1; }
FIRST=${IMGS[0]} LASTI=${IMGS[-1]}
key() { basename "$1" .png; }
imin() { local t; t=$(logtime "$(key "$1")"); [ -n "$t" ] && elapsed "$t" || echo "?"; }
SCORE=$(tail -n 1 "$LOG" | sed -n 's/.*score \([0-9]\+\).*/\1/p')

clip_seg a $((10 * FPS)) "$FINAL_MIN"
still_seg b "$FIRST" $((2 * FPS)) "$(imin "$FIRST")" "$(caption "this is first iteration")"
# 13 s slideshow: integer frame split so the total is exactly 390 frames
N=${#IMGS[@]} TOT=$((13 * FPS)) acc=0
for i in "${!IMGS[@]}"; do
  f=$(( TOT * (i + 1) / N - acc )); acc=$((acc + f))
  p=${IMGS[$i]}
  still_seg "c$(printf %03d "$i")" "$p" "$f" "$(imin "$p")" \
    "drawtext=fontfile=$BOLD:textfile=$(tf "$(key "$p")"):fontsize=34:fontcolor=white:borderw=3:bordercolor=0x335577:x=24:y=20"
done
still_seg d "$LASTI" $((5 * FPS)) "$(imin "$LASTI")" "$(caption "last iteration (score ${SCORE:-?})")"
clip_seg e $((30 * FPS)) "$FINAL_MIN"

printf "file '%s'\n" "${SEGS[@]}" > "$TMP/list.txt"
mkdir -p "$(dirname "$OUT")"
ffmpeg -y -loglevel error -f concat -safe 0 -i "$TMP/list.txt" -c copy -movflags +faststart "$OUT"
DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT")
echo "$OUT duration=${DUR}s encode=$(echo "$(date +%s.%N) - $T0" | bc)s"
