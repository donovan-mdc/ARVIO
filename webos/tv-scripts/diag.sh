#!/bin/sh
# Finds what holds 127.0.0.1:8787, then restarts the ARVIO server in a bounded foreground test.
T() { s=$1; shift; "$@" & p=$!; ( sleep $s; kill -9 $p 2>/dev/null ) & w=$!; wait $p 2>/dev/null; r=$?; kill $w 2>/dev/null; return $r; }
echo "== listeners"; (netstat -tlnp 2>/dev/null || netstat -tln) | grep -E ':3000|:8787|:8090'
for d in /proc/[0-9]*; do
  c=$(tr '\0' ' ' < $d/cmdline 2>/dev/null)
  case "$c" in *server.cjs*|*TorrServer*|*torrserver*) echo "pid ${d#/proc/} state=$(awk '/^State/{print $2}' $d/status) rss=$(awk '/^VmRSS/{print $2$3}' $d/status): $(echo $c | cut -c1-160)";; esac
done
echo "== request to the running server (5 s cap)"
T 6 wget -q -O - http://127.0.0.1:8787/version.json; echo " rc=$?"
echo "== kill all ARVIO servers"
for d in /proc/[0-9]*; do grep -q 'server.cjs' $d/cmdline 2>/dev/null && kill -9 ${d#/proc/} && echo "killed ${d#/proc/}"; done
sleep 2
echo "== foreground test (25 s)"
/media/developer/arvio/start.sh > /tmp/arvio-diag.log 2>&1 </dev/null &
SP=$!
i=0; while [ $i -lt 20 ]; do sleep 1; i=$((i+1)); T 4 wget -q -O /tmp/arvio-v.json http://127.0.0.1:8787/version.json && { echo "answered after ${i}s: $(cat /tmp/arvio-v.json)"; break; }; done
T 6 wget -q -O /dev/null http://127.0.0.1:8787/; echo "index rc=$?"
T 6 wget -q -O - http://127.0.0.1:8787/api/geo; echo " geo rc=$?"
echo "== server log"; cat /tmp/arvio-diag.log | sed 's#//[^@ ]*@#//***@#g' | tail -30
ls /mnt/lg/cmn_data/arvio/runtime/usr/share/icu 2>/dev/null
kill -9 $SP 2>/dev/null
for d in /proc/[0-9]*; do grep -q 'server.cjs' $d/cmdline 2>/dev/null && kill -9 ${d#/proc/}; done
echo "== start detached for real"
if command -v setsid >/dev/null 2>&1; then setsid /media/developer/arvio/start.sh >/tmp/arvio-server.log 2>&1 </dev/null & else (nohup /media/developer/arvio/start.sh >/tmp/arvio-server.log 2>&1 </dev/null &); fi
sleep 8; T 5 wget -q -O - http://127.0.0.1:8787/version.json; echo " final rc=$?"
exit 0
