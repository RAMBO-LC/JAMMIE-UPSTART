"""Serve the running local evaluator site on a specific private network address."""
import ipaddress
import json
import sys
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

ADDRESS = ipaddress.IPv4Address(sys.argv[1])
if not ADDRESS.is_private or ADDRESS.is_loopback or ADDRESS.is_unspecified:
    raise SystemExit("Choose the private IPv4 address of your Wi-Fi interface.")
PORT = 8796
AUTH_PATHS = {
    "/identitytoolkit.googleapis.com/v1/accounts:" + action
    for action in ("signUp", "signInWithPassword", "lookup")
} | {"/securetoken.googleapis.com/v1/token", "/identitytoolkit.googleapis.com/v1/projects"}


class EvaluatorHandler(BaseHTTPRequestHandler):
    def forward(self):
        path = urlsplit(self.path).path
        auth_request = path in AUTH_PATHS
        if self.headers.get("Host") != f"{ADDRESS}:{PORT}" or self.headers.get("Origin") not in (None, f"http://{ADDRESS}:{PORT}"):
            self.send_error(403)
            return
        length = int(self.headers.get("Content-Length", 0))
        if not 0 <= length <= (12*1024*1024 if path == "/api/action" else 16384):
            self.send_error(413)
            return
        upstream = HTTPConnection("127.0.0.1", 9099 if auth_request else PORT, timeout=60)
        headers = {key: self.headers[key] for key in ("Authorization", "Content-Type") if key in self.headers}
        try:
            upstream.request(self.command, self.path, self.rfile.read(length), headers)
            response = upstream.getresponse()
            data = response.read()
            if path == "/api/auth-config" and response.status == 200:
                config = json.loads(data)
                if config.get("emulator") != "127.0.0.1:9099":
                    self.send_error(503, "Local emulator required")
                    return
                config["emulator"] = f"{ADDRESS}:{PORT}"
                data = json.dumps(config).encode()
            self.send_response(response.status)
            for key in ("Content-Type", "Cache-Control", "X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy"):
                if response.getheader(key):
                    self.send_header(key, response.getheader(key))
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except OSError:
            self.send_error(502)
        finally:
            upstream.close()

    do_GET = forward
    do_POST = forward


ThreadingHTTPServer((str(ADDRESS), PORT), EvaluatorHandler).serve_forever()
