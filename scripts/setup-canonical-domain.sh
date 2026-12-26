#!/usr/bin/env bash
# Configure HTTPS for robustino.ru and www.robustino.ru and redirect to one host.
# Usage on VPS: bash /root/robustino/scripts/setup-canonical-domain.sh [/etc/nginx/sites-enabled/default]
set -euo pipefail

SITE_CONF="${1:-}"
if [[ -z "$SITE_CONF" ]]; then
  for c in /etc/nginx/sites-enabled/default /etc/nginx/sites-enabled/robustino \
           /etc/nginx/sites-available/default /etc/nginx/sites-available/robustino; do
    if [[ -f "$c" ]]; then SITE_CONF="$c"; break; fi
  done
fi

if [[ -z "${SITE_CONF:-}" || ! -f "$SITE_CONF" ]]; then
  echo "Не найден nginx site conf" >&2
  exit 1
fi
if [[ "$(id -u)" != "0" ]]; then
  echo "Запустите скрипт от root" >&2
  exit 1
fi
command -v certbot >/dev/null
command -v nginx >/dev/null
command -v openssl >/dev/null

python3 - "$SITE_CONF" <<'PY'
import os, re, shutil, subprocess, sys, tempfile, time
from pathlib import Path

path = Path(sys.argv[1]).resolve()
original = path.read_text()
webroot = Path("/var/www/robustino-acme")
cert = "/etc/letsencrypt/live/robustino.ru/fullchain.pem"
key = "/etc/letsencrypt/live/robustino.ru/privkey.pem"
domains = {"robustino.ru", "www.robustino.ru"}
begin = "# BEGIN robustino-canonical-domain"
end = "# END robustino-canonical-domain"

def run(*args, check=True):
    return subprocess.run(args, check=check, text=True)

def tokens(text):
    # Tokenize enough of nginx syntax to find top-level server blocks.
    pattern = re.compile(r'''\#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{};]|[^\s{};\#"']+''')
    return [(m.group(), m.start(), m.end()) for m in pattern.finditer(text)
            if not m.group().startswith("#")]

def server_blocks(text):
    ts = tokens(text)
    blocks = []
    depth = 0
    for i, (tok, start, stop) in enumerate(ts):
        if tok == "{":
            if depth == 0 and i > 0 and ts[i - 1][0] == "server":
                opening = i
                block_start = ts[i - 1][1]
            depth += 1
        elif tok == "}":
            depth -= 1
            if depth == 0 and "opening" in locals() and opening is not None:
                blocks.append((block_start, stop))
                opening = None
    return blocks

def directives(block):
    # Only directives directly inside this server block.
    result = []
    depth = 0
    current = []
    for tok in tokens(block):
        value = tok[0]
        if value == "{":
            depth += 1
            current = []
        elif value == "}":
            depth -= 1
            current = []
        elif value == ";":
            if depth == 1 and current:
                result.append(current)
            current = []
        elif depth == 1:
            current.append(tok)
    return result

def build(text, https):
    text = re.sub(
        r"\n?" + re.escape(begin) + r".*?" + re.escape(end) + r"\n?",
        "\n", text, flags=re.S
    )
    main = []
    edits = []
    for start, stop in server_blocks(text):
        block = text[start:stop]
        ds = directives(block)
        listens = [[t[0] for t in d[1:]] for d in ds if d[0][0] == "listen"]
        names = [d for d in ds if d[0][0] == "server_name"]
        hostnames = [t[0] for d in names for t in d[1:]]
        if not domains.intersection(hostnames):
            continue
        is_ssl = any("ssl" in l or any(x == "443" or x.endswith(":443") for x in l)
                     for l in listens)
        is_http = not listens or any(
            any(x == "80" or x.endswith(":80") for x in l) for l in listens
        )
        if is_ssl and is_http:
            raise SystemExit("Найден server с HTTP и HTTPS одновременно; разделите его вручную.")
        if is_ssl and "robustino.ru" in hostnames:
            main.append((block, ds, listens))
            remove = {"www.robustino.ru"}
        else:
            remove = domains
        if not set(hostnames) - remove:
            edits.append((start, stop, ""))
            continue
        for d in names:
            remaining = [t[0] for t in d[1:] if t[0] not in remove]
            if len(remaining) != len(d) - 1:
                a = start + d[0][1]
                b = text.index(";", start + d[-1][2]) + 1
                edits.append((a, b, "server_name " + " ".join(remaining) + ";"))
    if len(main) != 1:
        raise SystemExit(f"Ожидался один HTTPS server для robustino.ru, найдено: {len(main)}")

    block, ds, listens = main[0]
    ssl_cert = [d[1][0] for d in ds if d[0][0] == "ssl_certificate" and len(d) > 1]
    if ssl_cert != [cert]:
        raise SystemExit(f"Неожиданный сертификат основного сайта: {ssl_cert}")

    for a, b, replacement in sorted(edits, reverse=True):
        text = text[:a] + replacement + text[b:]

    ipv6 = any(l and l[0].startswith("[::]") for l in listens)
    http_listen = "    listen 80;\n" + ("    listen [::]:80;\n" if ipv6 else "")
    https_listen = "    listen 443 ssl;\n" + ("    listen [::]:443 ssl;\n" if ipv6 else "")
    redirect = "    return 301 https://robustino.ru$request_uri;\n"
    added = f"""
{begin}
server {{
{http_listen}    server_name robustino.ru www.robustino.ru;

    location ^~ /.well-known/acme-challenge/ {{
        root {webroot};
        default_type text/plain;
        try_files $uri =404;
    }}

    location / {{
        return 301 https://robustino.ru$request_uri;
    }}
}}
"""
    if https:
        ssl_options = ""
        for d in ds:
            if d[0][0] == "ssl_dhparam":
                ssl_options += "    " + " ".join(t[0] for t in d) + ";\n"
            elif d[0][0] == "include" and len(d) > 1 and "ssl" in d[1][0]:
                ssl_options += "    " + " ".join(t[0] for t in d) + ";\n"
        http2 = any("http2" in l for l in listens)
        if http2:
            https_listen = https_listen.replace(" ssl;", " ssl http2;")
        for d in ds:
            if d[0][0] == "http2":
                ssl_options += "    " + " ".join(t[0] for t in d) + ";\n"
        added += f"""
server {{
{https_listen}    server_name www.robustino.ru;
    ssl_certificate {cert};
    ssl_certificate_key {key};
{ssl_options}{redirect}}}
"""
    added += end + "\n"
    return text.rstrip() + "\n" + added

def write(text):
    fd, tmp = tempfile.mkstemp(prefix=".robustino-nginx-", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w") as f:
            f.write(text)
        shutil.copymode(path, tmp)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)

def apply(text):
    write(text)
    run("nginx", "-t")
    run("systemctl", "reload", "nginx")

def certificate_domains():
    if not Path(cert).exists():
        return set()
    result = subprocess.run(
        ["openssl", "x509", "-in", cert, "-noout", "-ext", "subjectAltName"],
        check=True, text=True, capture_output=True
    )
    return set(re.findall(r"DNS:([^,\s]+)", result.stdout))

# Validate the configuration before changing anything.
build(original, False)
build(original, True)
run("nginx", "-t")

backup_dir = Path("/root/backups")
backup_dir.mkdir(parents=True, exist_ok=True)
backup = backup_dir / f"nginx-before-canonical-{time.strftime('%Y%m%d-%H%M%S')}.conf"
shutil.copy2(path, backup)
print(f"Backup: {backup}")

try:
    (webroot / ".well-known" / "acme-challenge").mkdir(parents=True, exist_ok=True)
    existing = certificate_domains()
    ready = domains.issubset(existing)
    apply(build(original, ready))

    if not ready:
        all_domains = sorted(existing | domains)
        cmd = [
            "certbot", "certonly", "--webroot", "-w", str(webroot),
            "--cert-name", "robustino.ru", "--expand", "--non-interactive",
        ]
        for domain in all_domains:
            cmd += ["-d", domain]
        run(*cmd)
        if not domains.issubset(certificate_domains()):
            raise RuntimeError("Сертификат не содержит оба домена")
        apply(build(original, True))

    hook = Path("/etc/letsencrypt/renewal-hooks/deploy/robustino-nginx-reload")
    hook.parent.mkdir(parents=True, exist_ok=True)
    hook.write_text("#!/bin/sh\nset -eu\nnginx -t\nsystemctl reload nginx\n")
    hook.chmod(0o755)
except BaseException:
    print("Ошибка: восстанавливаю предыдущую конфигурацию nginx", file=sys.stderr)
    try:
        apply(original)
    except Exception as e:
        print(f"Не удалось восстановить nginx: {e}. Backup: {backup}", file=sys.stderr)
    raise

print("Готово: все HTTP и www-адреса перенаправляются на https://robustino.ru")
PY
