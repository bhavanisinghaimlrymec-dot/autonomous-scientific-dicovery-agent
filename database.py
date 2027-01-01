"""Root database connection helper reusing the backend MySQL service."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent
load_dotenv(ROOT_DIR / ".env", override=False)

BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.database import get_connection, get_database_config  # noqa: E402, F401


if __name__ == "__main__":
    try:
        connection = get_connection()
        print("Database connected successfully!")
        connection.close()
    except Exception as exc:  # noqa: BLE001
        print("Connection Error:", exc)
        sys.exit(1)
