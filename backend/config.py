"""Settings read from the environment (or the .env file next to README.md)."""
import os
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = Path(os.environ.get("JOURNAL_ENV_FILE") or ROOT / ".env")
load_dotenv(ENV_FILE)


def flag(name, default=False):
    value = os.environ.get(name)
    if value is None or value.strip() == "":
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


def required(*names):
    missing = [n for n in names if not os.environ.get(n)]
    if missing:
        raise RuntimeError(
            f"Missing in {ENV_FILE}: {', '.join(missing)}. "
            "Add the DB_* values yourself; run 'python backend/manage.py setup' to create the two keys."
        )
    return [os.environ[n] for n in names]


def database():
    host, port, user, password = required("DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD")
    return {
        "host": host,
        "port": int(port),
        "user": user,
        "password": password,
        "use_pure": True,
        "connection_timeout": 10,
        # Encrypt traffic to the database. Set DB_SSL=off only for a server without TLS.
        "ssl_disabled": not flag("DB_SSL", True),
        "charset": "utf8mb4",
    }


def database_name():
    name = os.environ.get("DB_NAME") or "trading_journal"
    if not name.replace("_", "").replace("-", "").isalnum():
        raise RuntimeError("DB_NAME may only contain letters, numbers, - and _.")
    return name


# --- Encryption for saved exchange keys ---

def _cipher():
    (key,) = required("ENCRYPTION_KEY")
    return Fernet(key.encode())


def encrypt(text):
    return _cipher().encrypt(text.encode()).decode() if text else None


def decrypt(token):
    if not token:
        return ""
    try:
        return _cipher().decrypt(token.encode()).decode()
    except InvalidToken:
        # ENCRYPTION_KEY changed since the value was saved: treat it as not set.
        return ""
