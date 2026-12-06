"""Vercel entry point for the Encore demo API.

The local demo already exposes the complete HTTP contract through
``server.Handler``. Vercel's Python runtime can host the same
``BaseHTTPRequestHandler`` subclass, so the hosted storefront and the local
demo share one implementation of catalogue, booking, and vendor routing.
"""

from pathlib import Path
import sys

APP_ROOT = Path(__file__).resolve().parents[1]
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

from server import Handler as _EncoreHandler, initialize

initialize()


class handler(_EncoreHandler):
    """Vercel's Python runtime entry point."""

    pass
