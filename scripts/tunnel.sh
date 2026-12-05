#!/usr/bin/env bash
# Optional remote access. Default is localhost-only; nothing here runs automatically.
# mode: serve (private, default) | funnel (public) | off | cloudflare
set -euo pipefail
mode="${1:-serve}"
case "$mode" in
  serve) tailscale serve --bg 8787; echo 'Private tailnet URL active.' ;;
  funnel)
    echo 'WARNING: public access. Ensure a long random token is configured.' >&2
    read -r -p 'Type PUBLIC to continue: ' confirm
    [ "$confirm" = PUBLIC ] || exit 1
    tailscale funnel --bg 8787; echo 'Public Funnel active: tailscale funnel status' ;;
  off) tailscale funnel reset 2>/dev/null || true; tailscale serve reset 2>/dev/null || true; echo 'Tunnel removed.' ;;
  cloudflare) cloudflared tunnel --url http://127.0.0.1:8787 ;;
  *) echo 'Usage: tunnel.sh [serve|funnel|off|cloudflare]' >&2; exit 2 ;;
esac
