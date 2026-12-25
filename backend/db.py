"""Database schema and queries. Every query on trades and strategies takes a user id."""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import mysql.connector

import config

# New tables carry a journal_ prefix, so the first version's `trades` and
# `settings` tables are never changed.
SCHEMA = [
    """
    CREATE TABLE IF NOT EXISTS journal_users (
        id INT PRIMARY KEY AUTO_INCREMENT,
        email VARCHAR(190) NOT NULL UNIQUE,
        name VARCHAR(80) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        session_version INT NOT NULL DEFAULT 1,
        currency CHAR(3) NOT NULL DEFAULT 'USD',
        timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
        account_size DECIMAL(20, 2) NULL,
        risk_pct DECIMAL(5, 2) NULL,
        delta_key TEXT NULL,
        delta_secret TEXT NULL,
        delta_url VARCHAR(255) NULL,
        last_sync_at DATETIME NULL,
        created_at DATETIME NOT NULL
    ) DEFAULT CHARSET = utf8mb4
    """,
    """
    CREATE TABLE IF NOT EXISTS journal_strategies (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        name VARCHAR(60) NOT NULL,
        rules TEXT NULL,
        UNIQUE KEY one_name_per_user (user_id, name),
        FOREIGN KEY (user_id) REFERENCES journal_users (id) ON DELETE CASCADE
    ) DEFAULT CHARSET = utf8mb4
    """,
    """
    CREATE TABLE IF NOT EXISTS journal_trades (
        user_id INT NOT NULL,
        id VARCHAR(64) NOT NULL,
        asset VARCHAR(50) NOT NULL,
        direction VARCHAR(5) NOT NULL,
        entry_time DATETIME NOT NULL,
        exit_time DATETIME NULL,
        entry_price DECIMAL(24, 8) NOT NULL,
        exit_price DECIMAL(24, 8) NULL,
        size DECIMAL(24, 8) NOT NULL,
        stop_loss DECIMAL(24, 8) NULL,
        target_price DECIMAL(24, 8) NULL,
        realized_pnl DECIMAL(24, 8) NULL,
        fees DECIMAL(24, 8) NOT NULL DEFAULT 0,
        strategy_id INT NULL,
        mistakes VARCHAR(255) NOT NULL DEFAULT '',
        notes TEXT NULL,
        review TEXT NULL,
        external_ref_id VARCHAR(190) NULL,
        PRIMARY KEY (user_id, id),
        UNIQUE KEY one_fill_pair_per_user (user_id, external_ref_id),
        FOREIGN KEY (user_id) REFERENCES journal_users (id) ON DELETE CASCADE,
        FOREIGN KEY (strategy_id) REFERENCES journal_strategies (id) ON DELETE SET NULL
    ) DEFAULT CHARSET = utf8mb4
    """,
    """
    CREATE TABLE IF NOT EXISTS journal_login_failures (
        id INT PRIMARY KEY AUTO_INCREMENT,
        email VARCHAR(190) NOT NULL,
        ip VARCHAR(64) NOT NULL,
        failed_at DATETIME NOT NULL,
        KEY recent (ip, failed_at)
    ) DEFAULT CHARSET = utf8mb4
    """,
]

TRADE_FIELDS = [
    "id", "asset", "direction", "entry_time", "exit_time", "entry_price", "exit_price", "size",
    "stop_loss", "target_price", "realized_pnl", "fees", "strategy_id", "mistakes", "notes",
    "review", "external_ref_id",
]
NUMBER_FIELDS = [
    "entry_price", "exit_price", "size", "stop_loss", "target_price", "realized_pnl", "fees",
]
TIME_FORMAT = "%Y-%m-%d %H:%M:%S"


def utc_now():
    return datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)


def connect(with_database=True):
    settings = config.database()
    if with_database:
        settings["database"] = config.database_name()
    return mysql.connector.connect(**settings)


def create_schema():
    """Create the database and any missing tables. Never drops or alters one."""
    conn = connect(with_database=False)
    try:
        cursor = conn.cursor()
        name = config.database_name()
        cursor.execute(f"CREATE DATABASE IF NOT EXISTS `{name}`")
        cursor.execute(f"USE `{name}`")
        for statement in SCHEMA:
            cursor.execute(statement)
        conn.commit()
    finally:
        conn.close()


def rows(conn, sql, params=()):
    cursor = conn.cursor(dictionary=True)
    cursor.execute(sql, params)
    result = cursor.fetchall()
    cursor.close()
    return result


def row(conn, sql, params=()):
    found = rows(conn, sql, params)
    return found[0] if found else None


def run(conn, sql, params=()):
    cursor = conn.cursor()
    cursor.execute(sql, params)
    changed, new_id = cursor.rowcount, cursor.lastrowid
    cursor.close()
    return changed, new_id


# --- Users ---

def user_by_email(conn, email):
    return row(conn, "SELECT * FROM journal_users WHERE email = %s", (email,))


def user_by_id(conn, user_id):
    return row(conn, "SELECT * FROM journal_users WHERE id = %s", (user_id,))


def create_user(conn, email, name, password_hash, tz):
    _, user_id = run(
        conn,
        "INSERT INTO journal_users (email, name, password_hash, timezone, created_at) VALUES (%s, %s, %s, %s, %s)",
        (email, name, password_hash, tz, utc_now()),
    )
    return user_id


def set_password(conn, user_id, password_hash):
    """Also signs the user out everywhere, because old sessions carry the old version."""
    run(
        conn,
        "UPDATE journal_users SET password_hash = %s, session_version = session_version + 1 WHERE id = %s",
        (password_hash, user_id),
    )


# --- Strategies ---

def strategies(conn, user_id):
    return rows(conn, "SELECT id, name, rules FROM journal_strategies WHERE user_id = %s ORDER BY name", (user_id,))


def strategy_ids_by_name(conn, user_id, names):
    """Ids for these strategy names, creating the ones that don't exist yet."""
    ids = {s["name"].casefold(): s["id"] for s in strategies(conn, user_id)}
    for name in names:
        if name.casefold() not in ids:
            # The database also treats "Café" and "Cafe" as one name: then this gives the id it already has.
            _, ids[name.casefold()] = run(
                conn,
                "INSERT INTO journal_strategies (user_id, name, rules) VALUES (%s, %s, '') "
                "ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)",
                (user_id, name),
            )
    return ids


# --- Trades ---

def market_session(entry_time, tz):
    """The market open at entry. Sessions are fixed 8-hour blocks of the UTC day."""
    hour = entry_time.replace(tzinfo=tz).astimezone(timezone.utc).hour
    return ("Asia", "London", "New York")[hour // 8]


def trades(conn, user):
    tz = ZoneInfo(user["timezone"])
    found = rows(
        conn,
        f"SELECT {', '.join(TRADE_FIELDS)} FROM journal_trades WHERE user_id = %s ORDER BY entry_time DESC, id",
        (user["id"],),
    )
    for trade in found:
        trade["session"] = market_session(trade["entry_time"], tz)
        for key in ("entry_time", "exit_time"):
            if trade[key]:
                trade[key] = trade[key].strftime(TIME_FORMAT)
        for key in NUMBER_FIELDS:
            if trade[key] is not None:
                trade[key] = float(trade[key])
        trade["source"] = "delta" if trade["external_ref_id"] else "manual"
    return found


def add_trades(conn, user_id, new_trades):
    """Insert trades, leaving any that are already there untouched. Returns how many were new."""
    if not new_trades:
        return 0
    before = row(conn, "SELECT COUNT(*) AS n FROM journal_trades WHERE user_id = %s", (user_id,))["n"]
    marks = ", ".join(["%s"] * (len(TRADE_FIELDS) + 1))
    sql = (
        f"INSERT INTO journal_trades (user_id, {', '.join(TRADE_FIELDS)}) VALUES ({marks}) "
        "ON DUPLICATE KEY UPDATE user_id = user_id"
    )
    values = [(user_id, *(t.get(field) for field in TRADE_FIELDS)) for t in new_trades]
    cursor = conn.cursor()
    for start in range(0, len(values), 500):
        cursor.executemany(sql, values[start:start + 500])
    cursor.close()
    after = row(conn, "SELECT COUNT(*) AS n FROM journal_trades WHERE user_id = %s", (user_id,))["n"]
    return after - before


def update_trade(conn, user_id, trade_id, trade):
    fields = [f for f in TRADE_FIELDS if f not in ("id", "external_ref_id")]
    run(
        conn,
        f"UPDATE journal_trades SET {', '.join(f + ' = %s' for f in fields)} WHERE user_id = %s AND id = %s",
        (*(trade.get(f) for f in fields), user_id, trade_id),
    )


def trade_exists(conn, user_id, trade_id):
    return row(conn, "SELECT id FROM journal_trades WHERE user_id = %s AND id = %s", (user_id, trade_id)) is not None
