#!/bin/sh
ps | grep -E 'server.cjs|TorrServer' | grep -v grep
(wget -q -T 3 -O - http://127.0.0.1:3000/version.json; echo) 2>&1
tail -30 /tmp/arvio-server.log 2>/dev/null
free -m; df -k /media/developer /mnt/lg/cmn_data
ls -la /var/lib/webosbrew/init.d
