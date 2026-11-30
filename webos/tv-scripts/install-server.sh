#!/bin/sh
# Installs and starts the ARVIO TV server (files pushed to /media/developer/arvio),
# and adds a Homebrew Channel boot hook so it starts with the TV.
H=/media/developer/arvio
# tv_push treats dest as a folder: unwrap single-file pushes (server.cjs/server.cjs).
for f in server.cjs server.env start.sh; do
  if [ -d "$H/$f" ]; then
    inner=$(ls -A "$H/$f" | head -1)
    [ -n "$inner" ] && mv "$H/$f/$inner" "$H/$f.tmp" && rm -rf "$H/$f" && mv "$H/$f.tmp" "$H/$f"
  fi
done
sed -i 's/\r$//' $H/start.sh $H/server.env 2>/dev/null
[ -f $H/server.cjs ] && [ -d $H/www ] && [ -f $H/start.sh ] || { echo "missing files in $H"; ls -la $H; exit 1; }
chmod +x $H/start.sh
# Port 3000 belongs to a webOS system service on this TV; ARVIO uses 8787.
sed -i 's/PORT=3000/PORT=8787/' $H/start.sh
RT=$H/runtime; [ -d $RT ] || RT=/mnt/lg/cmn_data/arvio/runtime
chmod +x $RT/lib/ld-musl-armhf.so.1 $RT/usr/bin/node
"$RT/lib/ld-musl-armhf.so.1" --library-path "$RT/lib:$RT/usr/lib" "$RT/usr/bin/node" -v || { echo "node runtime does not start"; exit 1; }
cat > /var/lib/webosbrew/init.d/70-arvio <<'HOOK'
#!/bin/sh
# ARVIO TV server (installed by ARVIO's webOS port)
( sleep 5; /media/developer/arvio/start.sh >/tmp/arvio-server.log 2>&1 </dev/null ) >/dev/null 2>&1 &
HOOK
chmod +x /var/lib/webosbrew/init.d/70-arvio
T() { s=$1; shift; "$@" & p=$!; ( sleep $s; kill -9 $p 2>/dev/null ) & w=$!; wait $p 2>/dev/null; r=$?; kill $w 2>/dev/null; return $r; }
for d in /proc/[0-9]*; do grep -q 'server.cjs' $d/cmdline 2>/dev/null && kill -9 ${d#/proc/}; done
sleep 1
# Fully detach (new session, no inherited fds) so the SSH session can close.
if command -v setsid >/dev/null 2>&1; then setsid $H/start.sh >/tmp/arvio-server.log 2>&1 </dev/null &
else (nohup $H/start.sh >/tmp/arvio-server.log 2>&1 </dev/null &) ; fi
i=0
while [ $i -lt 40 ]; do
  if T 4 wget -q -O /tmp/arvio-v.json http://127.0.0.1:8787/version.json 2>/dev/null && grep -q '"v"' /tmp/arvio-v.json; then
    echo "ARVIO server is up on 127.0.0.1:8787"
    T 6 wget -q -O /dev/null http://127.0.0.1:8787/; echo "index rc=$?"
    (T 6 wget -q -O - http://127.0.0.1:8787/api/tv-defaults.js 2>/dev/null | sed 's#//[^@]*@#//***@#')
    free -m
    exit 0
  fi
  i=$((i+1)); sleep 1
done
echo "server did not come up:"; tail -40 /tmp/arvio-server.log; exit 1
