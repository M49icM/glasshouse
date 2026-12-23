#!/bin/sh
# What one look for stuck children costs: 20 of them, from tvwebctl's own function. $1: tvwebctl, reads only.
sed -n '/^stuck_children() {/,/^}/p' "$1" > /tmp/palmtest/fn.sh
. /tmp/palmtest/fn.sh
pid=$(cat /var/run/tvweb.pid)
time ( i=0; while [ $i -lt 20 ]; do stuck_children "$pid" >/dev/null; i=$((i+1)); done )
ls -d /proc/[0-9]* | wc -l
