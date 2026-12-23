#!/bin/sh
# On the TV: sh run.sh. About 4 minutes; each part in its own process, killed if it overruns.
cd "$(dirname "$0")" || exit 1
part() { # name, limit, command...
  n=$1; lim=$2; shift 2
  "$@" > "out-$n.txt" 2>&1 & p=$!
  ( sleep "$lim"; kill -9 $p 2>/dev/null ) & k=$!
  wait $p; echo "$n: exit $?"; kill $k 2>/dev/null
  tail -4 "out-$n.txt"
}
for i in 1 2 3; do part now$i 45 env MODE=now SECS=20 /usr/bin/node stress.js; done
part held1 75 env MODE=held SECS=50 /usr/bin/node stress.js
part keep1 45 env MODE=keep SECS=20 /usr/bin/node stress.js
part cpukeep 60 env MODE=keep /usr/bin/node cpu.js
part cpuheld 60 env MODE=held /usr/bin/node cpu.js
