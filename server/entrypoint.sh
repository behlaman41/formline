#!/bin/sh
# Starts the server as the "node" user.
#
# Fly mounts a new volume owned by root, and mounts it over whatever the image
# has there, so its owner can only be fixed at startup. That one step needs
# root. Everything after it, including all code that handles requests, runs as
# "node" with no way to regain privileges.
set -eu

if [ "$(id -u)" -eq 0 ]; then
  database="${DATABASE_PATH:-/data/formline.sqlite}"
  # If the folder is missing, the server explains that and refuses to start.
  if [ -d "$(dirname "$database")" ]; then
    # -h: never follow a link that something running as "node" left here.
    chown -h node:node "$(dirname "$database")"
    for file in "$database" "$database-wal" "$database-shm" \
      "$database.created"; do
      if [ -e "$file" ]; then chown -h node:node "$file"; fi
    done
  fi
  exec setpriv --reuid=node --regid=node --init-groups \
    --inh-caps=-all --bounding-set=-all --no-new-privs "$@"
fi
exec "$@"
