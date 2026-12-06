"""Stateless Vercel API for the hosted Encore demo."""
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse, parse_qs
import json

ROOT = Path(__file__).resolve().parents[1]
CATALOG = json.loads((ROOT / "catalog.json").read_text(encoding="utf-8"))
VENDORS = {"splash": "Vendor A", "rocks": "Vendor B", "business-vendor-c": "Vendor C"}
PRODUCTS = [dict(item, vendor=list(VENDORS)[index % 3]) for index, item in enumerate(CATALOG)]

class handler(BaseHTTPRequestHandler):
    def _json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/auth-config":
            self._json(200, {"mode": "demo"})
        elif path == "/api/workspace":
            self._json(200, {"can_register": False, "vendor": "splash", "name": "Vendor A", "experience": PRODUCTS[0]["id"]})
        elif path == "/api/state":
            visitor = parse_qs(urlparse(self.path).query).get("visitor", ["Guest"])[0]
            self._json(200, {"visitor": visitor, "review_pattern": "operator review", "reply_routes": [], "vendors": VENDORS, "profiles": {key: {"business_name": value, "theme": "river"} for key, value in VENDORS.items()}, "products": PRODUCTS, "slots": [], "bookings": [], "tickets": [], "memories": [], "live_whatsapp": False})
        elif path in ("/api/resolutions", "/api/notifications"):
            self._json(200, [])
        else:
            self._json(404, {"error": "Not found"})

    def do_POST(self):
        if urlparse(self.path).path != "/api/action":
            self._json(404, {"error": "Not found"})
            return
        try:
            payload = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))) or b"{}")
        except (ValueError, TypeError):
            self._json(400, {"error": "Invalid JSON"})
            return
        if payload.get("action") == "thread-history":
            self._json(200, {"messages": []})
        elif payload.get("action") == "encore-discover":
            self._json(200, {"categories": [], "source": "hosted-demo"})
        elif payload.get("action") == "book":
            self._json(200, {"ok": True, "reference": "DEMO-VERCEL"})
        else:
            self._json(200, {"ok": True, "answer": "This hosted demo keeps the question with the selected vendor desk."})
