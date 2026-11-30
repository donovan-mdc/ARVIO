#!/bin/sh
# Starts the ARVIO TV server with the bundled musl Node 22. Used by the boot hook.
HOME_DIR=/media/developer/arvio
RT="$HOME_DIR/runtime"
[ -d "$RT" ] || RT=/mnt/lg/cmn_data/arvio/runtime
export ARVIO_TV_HOME="$HOME_DIR" ICU_DATA="$RT/usr/share/icu/74.2" SSL_CERT_FILE="$RT/etc/ssl/certs/ca-certificates.crt" PORT=8787 HOST=127.0.0.1 NODE_ENV=production
exec "$RT/lib/ld-musl-armhf.so.1" --library-path "$RT/lib:$RT/usr/lib" "$RT/usr/bin/node" --max-old-space-size=96 "$HOME_DIR/server.cjs"
