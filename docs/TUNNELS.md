# Remote access / tunnels

**Default: no tunnel.** The API binds to `127.0.0.1`; only this PC can reach it.
Nothing in setup or start enables remote access.

## Comparison

| Option | Public? | URL stable? | Setup | Best for |
| --- | --- | --- | --- | --- |
| Localhost | No | Yes | None | Same PC |
| Tailscale Serve | No (tailnet only) | Yes | `scripts\tunnel-on.bat` | Your own phone/laptop, safest |
| Tailscale Funnel | Yes | Yes | `scripts\tunnel-public.bat` | Access from anywhere without installing client |
| Cloudflare quick | Yes | **No** (changes each restart) | `scripts\tunnel-cloudflare.bat` | Temporary demos |
| Cloudflare named | Yes | Yes | Manual DNS setup | Long-term public hosting |
| Router port forward | Yes | With DDNS | Manual | Not recommended |

## Recommended: private Tailscale

1. Install Tailscale and log in on the MT5 machine and your phone.
2. `scripts\tunnel-on.bat` → runs `tailscale serve --bg 8787`.
3. Open `https://<machine-name>.<tailnet-name>.ts.net/?token=<token>`.

Only devices on your tailnet can connect. No public exposure.

## Public but stable: Tailscale Funnel

1. **Set a long random token first** (`config\config.yaml` → `api.ingest_token`).
2. `scripts\tunnel-public.bat`, type `PUBLIC` to confirm.
3. `tailscale funnel status` prints the URL.
4. Open `https://<funnel-url>/?token=<token>` on the remote device.

Anyone with the URL and token can place orders. Treat both as secrets. Turn it
off when not needed: `scripts\tunnel-off.bat`.

## Ephemeral: Cloudflare quick tunnel

`scripts\tunnel-cloudflare.bat` requires `cloudflared` on PATH and prints a
random `*.trycloudflare.com` URL. The URL changes every restart; use it only for
short sessions. No watchdog or auto-restart is included in this public copy.

For a stable Cloudflare URL, create a named tunnel and DNS record yourself:

```powershell
cloudflared tunnel create signal-tunnel
cloudflared tunnel route dns signal-tunnel signal.example.com
cloudflared tunnel run signal-tunnel   # with a config.json pointing to 127.0.0.1:8787
```

## Hardening checklist (public exposure)

- [ ] Token is 32+ random characters and not the example value.
- [ ] `mode: dry_run` until the first live test succeeds.
- [ ] Risk gates in config match your account rules.
- [ ] MT5 runs on a dedicated machine/account with limited permissions where possible.
- [ ] No tokenised URL in chat, screenshot, issue or commit.
- [ ] Tunnel stopped when not in use.
- [ ] OS firewall allows only the tunnel process, not a raw port forward.

## Turning it off

```powershell
.\scripts\tunnel-off.bat
```

This runs `tailscale funnel reset` and `tailscale serve reset`. The API keeps
running on localhost. Cloudflare quick tunnels stop when you close the window.
