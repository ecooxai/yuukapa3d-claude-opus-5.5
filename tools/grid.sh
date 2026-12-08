#!/bin/sh
# tools/grid.sh prefix [view...] -> prefix_grid.png (views side by side, 450 px wide each). Default views: front left back q34
p=$1; shift; [ $# -eq 0 ] && set -- front left back q34
in=""; f=""; i=0; lab=""
for v in "$@"; do in="$in -i ${p}_$v.png"; f="$f[$i]scale=450:-1[v$i];"; lab="$lab[v$i]"; i=$((i+1)); done
ffmpeg -loglevel error -y $in -filter_complex "${f}${lab}hstack=$i" ${p}_grid.png
