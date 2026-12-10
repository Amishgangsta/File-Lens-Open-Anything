#!/bin/bash
# ============================================================
# ORIGINAL SOFTWARE
#
# Creator: Randy Vickers
# Software Architect: Randy Vickers
# Copyright (c) 2026 Randy Vickers
#
# License: MIT
# File Lens is distributed under the MIT License, permitting use,
# modification, redistribution, and commercial application, subject to
# preservation of the original copyright and license notices; attribution
# to File Lens by Randy Vickers is encouraged.
# See the LICENSE file.
# ============================================================
# File Lens build computer helper, inside the container. Runs as root unless noted.
set -u
H=/home/user; CP=/var/lib/fl/cp; export DISPLAY=:1
as_user() { runuser -u user -- env DISPLAY=:1 HOME=$H XDG_RUNTIME_DIR=/tmp/xdg-user "$@"; }
case "${1:-}" in
  session-main)   # the container's main process: a 1280x800 screen and a window manager, then the app when a bundle names one
    mkdir -p $CP /tmp/xdg-user && chown user /tmp/xdg-user && chmod 700 /tmp/xdg-user
    [ -f /var/lib/fl/withheld.json ] && python3 /usr/local/lib/fl/verify.py --write-withheld $H /var/lib/fl/withheld.json
    [ -f /var/lib/fl/seed.tar ] && [ ! -f $CP/seed.tar ] && cp /var/lib/fl/seed.tar $CP/seed.tar
    as_user sh -c 'Xvfb :1 -screen 0 1280x800x24 -nolisten tcp -nolisten local >/tmp/xvfb.log 2>&1 &'
    for i in $(seq 50); do [ -e /tmp/.X11-unix/X1 ] && break; sleep 0.1; done
    as_user sh -c 'openbox >/tmp/openbox.log 2>&1 &'
    [ -f /var/lib/fl/app.json ] && "$0" launch-app
    exec sleep infinity ;;
  launch-app)     # start the bundle's app (app.json: command and arguments)
    python3 -c 'import json,shlex;a=json.load(open("/var/lib/fl/app.json"));print(shlex.join([a["command"],*a.get("arguments",[])]))' > /tmp/app.cmd
    "$0" launch sh -c "exec $(cat /tmp/app.cmd)" ;;
  launch)         # launch "$@" as the user; pid in /tmp/app.pid, exit code in /tmp/app.exit
    shift; rm -f /tmp/app.exit; printf '%q ' "$@" > /tmp/app.argv
    as_user sh -c '( sh -c "exec $(cat /tmp/app.argv)" >/tmp/app.log 2>&1; echo $? > /tmp/app.exit ) & echo $! > /tmp/app.pid' ;;
  app-state)      # running | exited CODE | none
    if [ -f /tmp/app.exit ]; then echo "exited $(cat /tmp/app.exit)"; elif [ -f /tmp/app.pid ] && kill -0 "$(cat /tmp/app.pid)" 2>/dev/null; then echo running; else echo none; fi ;;
  app-stop)
    if [ -f /tmp/app.pid ]; then pkill -TERM -P "$(cat /tmp/app.pid)" 2>/dev/null; sleep 1; pkill -KILL -u user -f -- "$(head -c 200 /tmp/app.argv 2>/dev/null | cut -d' ' -f1)" 2>/dev/null; fi; rm -f /tmp/app.pid ;;
  checkpoint)     # checkpoint NAME: the home folder as a tar and a sha256 list
    n=$2; [ -e "$CP/$n.tar" ] && { echo "exists" >&2; exit 3; }; sync
    tar -C $H --exclude=./.cache -cf "$CP/$n.tar" . && (cd $H && find . -path ./.cache -prune -o -type f -print0 | xargs -0 -r sha256sum) > "$CP/$n.sha" && wc -l < "$CP/$n.sha" ;;
  live-sha)       (cd $H && find . -path ./.cache -prune -o -type f -print0 | xargs -0 -r sha256sum) ;;
  sha)            cat "$CP/$2.sha" ;;
  show)           tar -xOf "$CP/$2.tar" "./$3" 2>/dev/null ;;
  get)            cat "$H/$2" ;;
  tar)            cat "$CP/$2.tar" ;;
  restore)        # restore NAME: put the home folder back as it was at the checkpoint, then relaunch the app
    "$0" app-stop; find $H -mindepth 1 -maxdepth 1 -exec rm -rf {} +; tar -C $H -xf "$CP/$2.tar"; chown -R user:user $H
    if [ -f /var/lib/fl/app.json ]; then "$0" launch-app; elif [ -f /tmp/app.argv ]; then as_user sh -c '( sh -c "exec $(cat /tmp/app.argv)" >/tmp/app.log 2>&1; echo $? > /tmp/app.exit ) & echo $! > /tmp/app.pid'; fi ;;
  verify)         # verify NAME|live: the task (JSON on stdin) checked against a checkpoint or the live home folder
    if [ "$2" = live ]; then python3 /usr/local/lib/fl/verify.py $H; else d=$(mktemp -d); tar -C "$d" -xf "$CP/$2.tar"; python3 /usr/local/lib/fl/verify.py "$d"; rc=$?; rm -rf "$d"; exit $rc; fi ;;
  titles)         as_user wmctrl -l 2>/dev/null | cut -d' ' -f5- ;;
  shot)           as_user import -window root "${2:-png}:-" ;;
  *) echo "fl: unknown command ${1:-}" >&2; exit 2 ;;
esac
