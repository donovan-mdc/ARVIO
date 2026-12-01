#!/bin/sh
# Removes the old static www before a fresh push (hashed chunk names would otherwise pile up
# and /media/developer is tight). The server is restarted by install-server afterwards.
H=/media/developer/arvio
rm -rf "$H/www"
df -h /media/developer | tail -1
