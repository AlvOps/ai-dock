#!/bin/sh
# Run by the Arch and Debian packages after installing. A menu or autostart entry in a home folder
# wins over the packaged one, so an old AppImage would keep starting. Rename those entries.
# Each change is made as the folder's owner, never as root.
for home in "${1:-/home}"/*; do
  [ -d "$home" ] || continue
  owner=$(stat -c %U "$home") || continue
  case $owner in root|UNKNOWN) continue ;; esac
  runuser -u "$owner" -- sh -c '
    for entry in "$1"/.local/share/applications/*.desktop "$1"/.config/autostart/*.desktop; do
      [ -f "$entry" ] || continue
      grep -qiE "^(Try)?Exec=.*ai.{0,2}dock[^/]*\.appimage" "$entry" || continue
      mv -f "$entry" "$entry.old" && echo "AI Dock: turned off an old AppImage entry, now $entry.old"
    done' sh "$home" || true
done
exit 0
