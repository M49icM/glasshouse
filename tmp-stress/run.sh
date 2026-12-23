#!/bin/sh
# On the TV: sh run.sh. About 6 minutes; each part in its own process, killed if it overruns.
cd "$(dirname "$0")" || exit 1
ulimit -c 0
part() { # name, limit, command...
  n=$1; lim=$2; shift 2
  "$@" > "out-$n.txt" 2>&1 & p=$!
  ( sleep "$lim"; kill -9 $p 2>/dev/null ) & k=$!
  wait $p; echo "$n: exit $?"; kill $k 2>/dev/null
  tail -2 "out-$n.txt"
}
for i in 1 2 3; do part now$i 40 env MODE=now SECS=20 /usr/bin/node stress.js; done
for i in 1 2 3 4 5; do part held$i 75 env MODE=held SECS=50 /usr/bin/node stress.js; done
part late 40 env MODE=held /usr/bin/node late.js
cat out-late.txt
sh scan.sh ./tvwebctl
