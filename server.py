"""Cloud Run & local ASGI launcher for BabyBaton."""
from __future__ import annotations

import os
import sys

# Ensure vendored packages and repo root are importable when launched via Procfile.
ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
VENDOR_DIR = os.path.join(ROOT_DIR, "vendor")
for path in (VENDOR_DIR, ROOT_DIR):
    if os.path.isdir(path) and path not in sys.path:
        sys.path.insert(0, path)

import uvicorn


def main() -> None:
    port = int(os.environ.get("PORT", "8080"))
    host = "0.0.0.0" if os.environ.get("K_SERVICE") else "127.0.0.1"
    uvicorn.run(
        "backend.main:app",
        host=host,
        port=port,
        proxy_headers=True,
        forwarded_allow_ips="*",
    )


if __name__ == "__main__":
    main()
