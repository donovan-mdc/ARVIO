#!/bin/sh
# Read-only: what the TV offers for running ARVIO's server locally.
echo "== node"; for n in /usr/bin/node /usr/local/bin/node $(command -v node 2>/dev/null); do [ -x "$n" ] && echo "$n $($n -v 2>&1)"; done
echo "== mounts"; grep -E " /media/developer | /mnt/lg/cmn_data | /tmp | /home " /proc/mounts
echo "== exec test"; for d in /media/developer /mnt/lg/cmn_data /home/root /tmp; do f="$d/.arvio-exec-test"; printf '#!/bin/sh\necho ok\n' > "$f" 2>/dev/null && chmod +x "$f" && echo "$d: $("$f" 2>&1)"; rm -f "$f"; done
echo "== disk"; df -k /media/developer /mnt/lg/cmn_data /home/root /tmp 2>/dev/null
echo "== mem"; free -m
echo "== torrserver data"; ls -la /media/developer/torrserver /home/root/torrserver 2>/dev/null | head -20
echo "== init.d"; ls -la /var/lib/webosbrew/init.d
echo "== tools"; for t in wget curl tar gzip xz unzip openssl busybox; do printf '%s: ' $t; command -v $t || echo none; done
