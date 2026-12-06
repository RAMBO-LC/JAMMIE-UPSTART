"""Package the Encore storefront for Vercel's Build Output API."""
import json
import os
from pathlib import Path
import re
import shutil

from category_navigation import category_navigation


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / ".vercel" / "output"
origin = os.environ.get("RENDER_API_ORIGIN", "").rstrip("/")
if not re.fullmatch(r"https://[a-z0-9-]+\.onrender\.com", origin):
    raise SystemExit("Set RENDER_API_ORIGIN to this backend's HTTPS onrender.com origin.")

catalog = json.loads((ROOT / "catalog.json").read_text())
nav = category_navigation(catalog)
if OUTPUT.exists():
    shutil.rmtree(OUTPUT)
static = OUTPUT / "static"
static.mkdir(parents=True)
for name in (
    "index.html", "account.html", "business.html", "auth.js", "account.js", "app.js",
    "business.js", "workspace.js", "style.css", "category-nav.css", "business.css", "workspace.css",
):
    data = (ROOT / name).read_bytes()
    if name.endswith(".html"):
        data = data.replace(b"<!-- adventure-categories -->", nav)
    (static / name).write_bytes(data)
shutil.copytree(ROOT / "assets", static / "assets")
config = {
    "version": 3,
    "routes": [
        {"src": "/api/(.*)", "dest": origin + "/api/$1"},
        {"src": "/", "dest": "/index.html"},
        {"handle": "filesystem"},
    ],
}
(OUTPUT / "config.json").write_text(json.dumps(config, indent=2) + "\n")
