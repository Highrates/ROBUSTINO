#!/usr/bin/env bash
# Patch nginx SEO HTML shells — tolerant of various `location /` styles.
# Usage: bash /root/robustino/scripts/patch-nginx-seo.sh [/etc/nginx/sites-enabled/default]

set -euo pipefail

SITE_CONF="${1:-}"
if [[ -z "$SITE_CONF" ]]; then
  for c in /etc/nginx/sites-enabled/default /etc/nginx/sites-enabled/robustino \
           /etc/nginx/sites-available/default /etc/nginx/sites-available/robustino; do
    if [[ -f "$c" ]]; then SITE_CONF="$c"; break; fi
  done
fi

if [[ -z "${SITE_CONF:-}" || ! -f "$SITE_CONF" ]]; then
  echo "Не найден nginx site conf"
  ls -la /etc/nginx/sites-enabled/ 2>/dev/null || true
  exit 1
fi

echo "Conf: $SITE_CONF"
echo "--- location / candidates ---"
grep -nE '^\s*location\s+/' "$SITE_CONF" | head -40 || true

python3 - "$SITE_CONF" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path).read()

snippet = """    # robustino-seo-routes
    location = /sitemap.xml {
        proxy_pass http://127.0.0.1:4000/api/seo/sitemap.xml;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
    location = /feed.yml {
        proxy_pass http://127.0.0.1:4000/api/seo/feed.yml;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
    location = / {
        proxy_pass http://127.0.0.1:4000/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Accept $http_accept;
    }
    location ~ ^/(products|about|articles|projects|upholstery)/?$ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Accept $http_accept;
    }
    location ~ ^/(product|article|page)/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Accept $http_accept;
    }

    location ~ "^/(?!(?:api|media|supabase-api|assets|icons|environments|materials|models|textures|seo-cache|\.well-known)(?:/|$))(?!.*\.[A-Za-z0-9]{1,8}/?$).+$" {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Accept $http_accept;
    }

    location = /index.html {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Accept $http_accept;
    }
    location ~ ^/seo-cache(?:/|$) {
        return 404;
    }
    location ~ "^/(?!(?:api|media|supabase-api|\.well-known)(?:/|$)).+$" {
        root /var/www/html;
        error_page 418 = @robustino_seo_document;
        if (!-f $request_filename) {
            return 418;
        }
__STATIC__
    }
    location @robustino_seo_document {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Accept $http_accept;
    }

"""

# Remove only the marked block, preserving the following catch-all location.
lines = text.splitlines(keepends=True)
kept = []
i = 0
while i < len(lines):
    if lines[i].strip() != "# robustino-seo-routes":
        kept.append(lines[i])
        i += 1
        continue
    i += 1
    while i < len(lines):
        current = lines[i].strip()
        if not current:
            i += 1
            continue
        if not current.startswith("location ") or re.match(r"location\s+/\s*(\{|$)", current):
            break
        depth = 0
        opened = False
        while i < len(lines):
            line = lines[i]
            i += 1
            # Quoted nginx regexes may contain quantifiers such as {1,8}.
            unquoted = re.sub(r'"(?:\\.|[^"\\])*"', '""', line)
            depth += unquoted.count("{") - unquoted.count("}")
            opened = opened or "{" in unquoted
            if opened and depth <= 0:
                break
text2 = "".join(kept)


# Keep the existing frontend server for files when the site proxies static content to it.
if re.search(r"proxy_pass\s+http://127\.0\.0\.1:3000\s*;", text2):
    static_handler = """        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;"""
else:
    static_handler = """        try_files $uri @robustino_seo_document;"""
snippet = snippet.replace("__STATIC__", static_handler)

# Match catch-all SPA root: `location / {` or `location /` then `{` on next line
# Exclude /api /media /assets /supabase etc.
patterns = [
    re.compile(r'(^[ \t]*location[ \t]+/[ \t]*\{)', re.M),
    re.compile(r'(^[ \t]*location[ \t]+/[ \t]*\n[ \t]*\{)', re.M),
]

matches = []
for pat in patterns:
    matches = list(pat.finditer(text2))
    if matches:
        break

# Fallback: insert before every `location /api` is wrong; try location that proxies to serve/pm2
if not matches:
    # Any exact path location / with proxy_pass or try_files
    for m in re.finditer(r'(^[ \t]*location[ \t]+/[ \t].*$)', text2, re.M):
        line = m.group(1)
        if re.search(r'location\s+/[a-zA-Z0-9_\-{]', line):
            continue  # /api /media /product etc.
        if re.match(r'^[ \t]*location[ \t]+/[ \t]*(\{|$)', line) or re.match(r'^[ \t]*location[ \t]+/[ \t]+', line):
            # verify it's really only "/"
            if re.match(r'^[ \t]*location[ \t]+/[ \t]*(\{|;|$)', line) or re.match(r'^[ \t]*location[ \t]+/\s*$', line):
                matches.append(m)
    # de-dup by start
    seen = set()
    uniq = []
    for m in matches:
        if m.start() not in seen:
            seen.add(m.start())
            uniq.append(m)
    matches = uniq

if not matches:
    print("FAIL: не нашёл catch-all location /")
    print("Покажите: grep -nE 'location' " + path)
    raise SystemExit(2)

# Canonical redirect servers must redirect every request directly.
canonical_ranges = [
    (m.start(), m.end())
    for m in re.finditer(
        r"# BEGIN robustino-canonical-domain.*?# END robustino-canonical-domain",
        text2,
        flags=re.S,
    )
]
matches = [
    m for m in matches
    if not any(start <= m.start() < end for start, end in canonical_ranges)
]

out = []
last = 0
for m in matches:
    out.append(text2[last:m.start()])
    out.append(snippet)
    out.append(m.group(0) if m.lastindex is None else m.group(1) if m.lastindex >= 1 else m.group(0))
    # If pattern captured only start, need full match
    last = m.end()
# Fix: always use full match span
out = []
last = 0
for m in matches:
    out.append(text2[last:m.start()])
    out.append(snippet)
    out.append(text2[m.start():m.end()])
    last = m.end()
out.append(text2[last:])
open(path, "w").write("".join(out))
print(f"Patched {path}: SEO block before {len(matches)}× location /")
PY

nginx -t
systemctl reload nginx
echo "Reloaded."

UA='Mozilla/5.0 (compatible; YandexBot/3.0)'
echo "--- public ---"
curl -sS -A "$UA" https://robustino.ru/products | grep -iE '<title>|canonical|seo-content' | head -8 || true
curl -sS -o /dev/null -w "products size=%{size_download} code=%{http_code}\n" -A "$UA" https://robustino.ru/products
