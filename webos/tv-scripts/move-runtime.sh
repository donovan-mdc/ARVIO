#!/bin/sh
# Moves the bundled Node runtime off the small app partition when /mnt/lg/cmn_data
# allows executables. start.sh looks in both places.
SRC=/media/developer/arvio/runtime
DST=/mnt/lg/cmn_data/arvio/runtime
[ -d "$SRC" ] || { echo "no runtime at $SRC"; exit 1; }
t=/mnt/lg/cmn_data/.arvio-exec-test
printf '#!/bin/sh\necho ok\n' > $t 2>/dev/null && chmod +x $t && [ "$($t 2>/dev/null)" = ok ] && CAN=1
rm -f $t
if [ -n "$CAN" ]; then
  rm -rf "$DST"; mkdir -p "$(dirname $DST)" && mv "$SRC" "$DST" && echo "runtime moved to $DST"
else
  echo "cmn_data is noexec; runtime stays in $SRC"
fi
df -k /media/developer /mnt/lg/cmn_data
