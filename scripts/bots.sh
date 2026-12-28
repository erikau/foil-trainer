#!/bin/sh
# Plays every lesson on every foil with the scripted player, four processes at a time.
d=$(mktemp -d); for p in 0 1 2 3; do node scripts/bots.ts $p 4 $1 > $d/$p & done; wait; cat $d/? | sort -n; rm -r "$d"
