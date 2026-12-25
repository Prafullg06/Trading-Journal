import logging
import re
import uuid
from datetime import timedelta
from functools import wraps
from zoneinfo import ZoneInfo, available_timezones

import mysql.connector
from flask import Flask, g, jsonify, request, session
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

import config
import db
import delta_sync
import trade_input
from delta_sync import DeltaError
from trade_input import InputError

(SECRET_KEY, _) = config.required("SECRET_KEY", "ENCRYPTION_KEY")

app = Flask(__name__, static_folder=str(config.ROOT / "frontend"), static_url_path="")
app.config.update(
    SECRET_KEY=SECRET_KEY,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=config.flag("HTTPS_ONLY"),
    PERMANENT_SESSION_LIFETIME=timedelta(days=30),
    MAX_CONTENT_LENGTH=20 * 1024 * 1024,
)
if config.flag("BEHIND_PROXY"):
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)

log = logging.getLogger("journal")

CURRENCIES = ("USD", "INR", "EUR", "GBP")
MAX_IMPORT_ROWS = 20000
# Compared against when an email is unknown, so both cases take equally long.
UNKNOWN_USER_HASH = generate_password_hash("no such user")


# --- Requests ---

class Refused(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def conn():
    if "conn" not in g:
        g.conn = db.connect()
    return g.conn


@app.teardown_appcontext
def close_connection(_error):
    open_connection = g.pop("conn", None)
    if open_connection:
        open_connection.close()


@app.before_request
def require_own_page():
    # Browsers don't let another website add this header, so it can't act for a signed-in user.
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("X-Requested-With") != "journal":
        raise Refused("This request didn't come from the journal.", 403)


@app.after_request
def protect(response):
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise Refused("The request was empty or not valid.")
    return data


def failure(message, status):
    return jsonify({"error": message}), status


@app.errorhandler(Refused)
def on_refused(error):
    return failure(str(error), error.status)


@app.errorhandler(InputError)
def on_input_error(error):
    return failure(str(error), 400)


@app.errorhandler(DeltaError)
def on_delta_error(error):
    return failure(str(error), 502)


@app.errorhandler(mysql.connector.Error)
def on_database_error(error):
    log.error("Database error: %s", error)
    return failure("The database isn't available right now. Try again in a minute.", 503)


@app.errorhandler(HTTPException)
def on_http_error(error):
    return failure(error.description, error.code) if request.path.startswith("/api/") else error


@app.errorhandler(Exception)
def on_unexpected_error(error):
    log.exception("Unexpected error on %s", request.path)
    return failure("Something went wrong on the server.", 500)


# --- Accounts ---

def signed_in(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        user = db.user_by_id(conn(), session["user"]) if "user" in session else None
        if not user or user["session_version"] != session.get("version"):
            session.clear()
            raise Refused("Sign in to continue.", 401)
        g.user = user
        return view(*args, **kwargs)
    return wrapped


def start_session(user):
    session.clear()
    session.permanent = True
    session["user"] = user["id"]
    session["version"] = user["session_version"]


def clean_password(value):
    password = str(value or "")
    if len(password) < 8:
        raise Refused("Use a password with at least 8 characters.")
    if len(password) > 200:
        raise Refused("Use a password with at most 200 characters.")
    return password


def clean_timezone(value):
    if value not in available_timezones():
        raise Refused("Choose a time zone from the list.")
    return value


def profile(user):
    key = config.decrypt(user["delta_key"])
    return {
        "name": user["name"],
        "email": user["email"],
        "currency": user["currency"],
        "timezone": user["timezone"],
        "account_size": float(user["account_size"]) if user["account_size"] is not None else None,
        "risk_pct": float(user["risk_pct"]) if user["risk_pct"] is not None else None,
        # The secret itself is never sent back to the browser.
        "delta": {
            "connected": bool(key and config.decrypt(user["delta_secret"])),
            "key_ending": key[-4:] if len(key) > 8 else "",
            "url": user["delta_url"] or delta_sync.API_URLS[0],
            "last_sync_at": user["last_sync_at"].isoformat() + "Z" if user["last_sync_at"] else None,
        },
    }


@app.post("/api/auth/register")
def register():
    if not config.flag("ALLOW_SIGNUP", True):
        raise Refused("New accounts are turned off on this site.", 403)
    data = body()
    email = trade_input.text(data.get("email"), "Email", 190, required=True).lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise Refused("Enter a full email address.")
    name = trade_input.text(data.get("name"), "Name", 80, required=True)
    password = clean_password(data.get("password"))
    tz = data.get("timezone") if data.get("timezone") in available_timezones() else "UTC"
    try:
        user_id = db.create_user(conn(), email, name, generate_password_hash(password), tz)
    except mysql.connector.IntegrityError:
        raise Refused("There is already an account with this email. Sign in instead.", 409)
    conn().commit()
    user = db.user_by_id(conn(), user_id)
    start_session(user)
    return jsonify({"user": profile(user)}), 201


@app.post("/api/auth/login")
def login():
    data = body()
    email = str(data.get("email") or "").strip().lower()[:190]
    ip = (request.remote_addr or "")[:64]
    since = db.utc_now() - timedelta(minutes=15)
    recent = db.row(
        conn(),
        "SELECT COUNT(*) AS from_ip, COALESCE(SUM(email = %s), 0) AS for_email "
        "FROM journal_login_failures WHERE ip = %s AND failed_at > %s",
        (email, ip, since),
    )
    if recent["for_email"] >= 8 or recent["from_ip"] >= 40:
        raise Refused("Too many wrong passwords. Wait 15 minutes, then try again.", 429)

    user = db.user_by_email(conn(), email)
    password = str(data.get("password") or "")[:200]
    correct = check_password_hash(user["password_hash"] if user else UNKNOWN_USER_HASH, password)
    if not user or not correct:
        db.run(conn(), "DELETE FROM journal_login_failures WHERE failed_at < %s", (since,))
        db.run(
            conn(), "INSERT INTO journal_login_failures (email, ip, failed_at) VALUES (%s, %s, %s)",
            (email, ip, db.utc_now()),
        )
        conn().commit()
        raise Refused("That email and password don't match.", 401)

    db.run(conn(), "DELETE FROM journal_login_failures WHERE email = %s AND ip = %s", (email, ip))
    conn().commit()
    start_session(user)
    return jsonify({"user": profile(user)})


@app.post("/api/auth/logout")
def logout():
    session.clear()
    return jsonify({})


@app.put("/api/auth/password")
@signed_in
def change_password():
    data = body()
    if not check_password_hash(g.user["password_hash"], str(data.get("current") or "")[:200]):
        raise Refused("Your current password isn't right.")
    db.set_password(conn(), g.user["id"], generate_password_hash(clean_password(data.get("new"))))
    conn().commit()
    start_session(db.user_by_id(conn(), g.user["id"]))
    return jsonify({})


@app.delete("/api/auth/account")
@signed_in
def delete_account():
    if not check_password_hash(g.user["password_hash"], str(body().get("password") or "")[:200]):
        raise Refused("Your password isn't right.")
    db.run(conn(), "DELETE FROM journal_users WHERE id = %s", (g.user["id"],))
    conn().commit()
    session.clear()
    return jsonify({})


# --- Journal ---

@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/api/health")
def health():
    conn().ping()
    return jsonify({"status": "healthy"})


@app.get("/api/journal")
@signed_in
def journal():
    return jsonify({
        "user": profile(g.user),
        "strategies": db.strategies(conn(), g.user["id"]),
        "trades": db.trades(conn(), g.user),
    })


def own_strategy(value):
    if value in (None, ""):
        return None
    found = db.row(
        conn(), "SELECT id FROM journal_strategies WHERE id = %s AND user_id = %s", (str(value), g.user["id"])
    )
    if not found:
        raise Refused("That strategy no longer exists. Choose another one.")
    return found["id"]


def chosen_strategy(data):
    """A strategy picked by id, or typed as a name. A new name becomes a new strategy."""
    name = trade_input.text(data.get("strategy"), "Strategy", 60)
    if name:
        return db.strategy_ids_by_name(conn(), g.user["id"], [name])[name.casefold()]
    return own_strategy(data.get("strategy_id"))


@app.post("/api/trades")
@signed_in
def add_trade():
    data = body()
    trade = trade_input.clean_trade(data, ZoneInfo(g.user["timezone"]))
    trade.update(id=f"mt_{uuid.uuid4().hex}", strategy_id=chosen_strategy(data))
    db.add_trades(conn(), g.user["id"], [trade])
    conn().commit()
    return jsonify({"id": trade["id"]}), 201


@app.put("/api/trades/<trade_id>")
@signed_in
def edit_trade(trade_id):
    data = body()
    if not db.trade_exists(conn(), g.user["id"], trade_id):
        raise Refused("That trade no longer exists.", 404)
    trade = trade_input.clean_trade(data, ZoneInfo(g.user["timezone"]))
    trade["strategy_id"] = chosen_strategy(data)
    db.update_trade(conn(), g.user["id"], trade_id, trade)
    conn().commit()
    return jsonify({"id": trade_id})


@app.delete("/api/trades/<trade_id>")
@signed_in
def delete_trade(trade_id):
    changed, _ = db.run(
        conn(), "DELETE FROM journal_trades WHERE user_id = %s AND id = %s", (g.user["id"], trade_id)
    )
    conn().commit()
    if not changed:
        raise Refused("That trade no longer exists.", 404)
    return jsonify({})


@app.delete("/api/trades")
@signed_in
def delete_all_trades():
    changed, _ = db.run(conn(), "DELETE FROM journal_trades WHERE user_id = %s", (g.user["id"],))
    conn().commit()
    return jsonify({"deleted": changed})


@app.post("/api/strategies")
@app.put("/api/strategies/<int:strategy_id>")
@signed_in
def save_strategy(strategy_id=None):
    data = body()
    name = trade_input.text(data.get("name"), "Name", 60, required=True)
    rules = trade_input.text(data.get("rules"), "Rules", 5000)
    try:
        if strategy_id is None:
            _, strategy_id = db.run(
                conn(), "INSERT INTO journal_strategies (user_id, name, rules) VALUES (%s, %s, %s)",
                (g.user["id"], name, rules),
            )
        else:
            db.run(
                conn(), "UPDATE journal_strategies SET name = %s, rules = %s WHERE id = %s AND user_id = %s",
                (name, rules, own_strategy(strategy_id), g.user["id"]),
            )
    except mysql.connector.IntegrityError:
        raise Refused("You already have a strategy with this name.", 409)
    conn().commit()
    return jsonify({"id": strategy_id})


@app.delete("/api/strategies/<int:strategy_id>")
@signed_in
def delete_strategy(strategy_id):
    db.run(conn(), "DELETE FROM journal_strategies WHERE id = %s AND user_id = %s", (strategy_id, g.user["id"]))
    conn().commit()
    return jsonify({})


@app.put("/api/settings")
@signed_in
def save_settings():
    data = body()
    if data.get("currency") not in CURRENCIES:
        raise Refused("Choose a currency from the list.")
    account_size = trade_input.number(data.get("account_size"), "Account size", positive=True)
    risk_pct = trade_input.number(data.get("risk_pct"), "Risk per trade", positive=True)
    if risk_pct is not None and risk_pct > 100:
        raise Refused("Risk per trade can be at most 100%.")
    db.run(
        conn(),
        "UPDATE journal_users SET name = %s, currency = %s, timezone = %s, account_size = %s, risk_pct = %s WHERE id = %s",
        (
            trade_input.text(data.get("name"), "Name", 80, required=True), data["currency"],
            clean_timezone(data.get("timezone")), account_size, risk_pct, g.user["id"],
        ),
    )
    conn().commit()
    return jsonify({"user": profile(db.user_by_id(conn(), g.user["id"]))})


# --- Delta Exchange ---

@app.put("/api/delta")
@signed_in
def connect_delta():
    data = body()
    key = trade_input.text(data.get("key"), "API key", 200, required=True)
    secret = trade_input.text(data.get("secret"), "API secret", 200, required=True)
    if data.get("url") not in delta_sync.API_URLS:
        raise Refused("Choose a region from the list.")
    delta_sync.fetch_page(key, secret, data["url"])  # Raises DeltaError if the key doesn't work
    db.run(
        conn(), "UPDATE journal_users SET delta_key = %s, delta_secret = %s, delta_url = %s WHERE id = %s",
        (config.encrypt(key), config.encrypt(secret), data["url"], g.user["id"]),
    )
    conn().commit()
    return jsonify({"user": profile(db.user_by_id(conn(), g.user["id"]))})


@app.delete("/api/delta")
@signed_in
def disconnect_delta():
    db.run(conn(), "UPDATE journal_users SET delta_key = NULL, delta_secret = NULL WHERE id = %s", (g.user["id"],))
    conn().commit()
    return jsonify({"user": profile(db.user_by_id(conn(), g.user["id"]))})


@app.post("/api/sync")
@signed_in
def sync():
    key, secret = config.decrypt(g.user["delta_key"]), config.decrypt(g.user["delta_secret"])
    if not key or not secret:
        raise Refused("Connect Delta Exchange first.")
    tz = ZoneInfo(g.user["timezone"])
    raw = delta_sync.fetch_delta_fills(key, secret, g.user["delta_url"] or delta_sync.API_URLS[0])
    fills = [
        delta_sync.api_fill(f, lambda t: trade_input.moment(t, "Fill time", tz, required=True, keep_fraction=True))
        for f in raw
    ]
    found = delta_sync.match_fills_to_trades(fills, "Synced from Delta Exchange")
    imported = db.add_trades(conn(), g.user["id"], found)
    db.run(conn(), "UPDATE journal_users SET last_sync_at = %s WHERE id = %s", (db.utc_now(), g.user["id"]))
    conn().commit()
    return jsonify({"found": len(found), "imported": imported})


# --- Import and backup ---

def import_rows(data, name):
    found = data.get(name) or []
    if not isinstance(found, list):
        raise Refused("That file isn't in a format the journal knows.")
    if len(found) > MAX_IMPORT_ROWS:
        raise Refused(f"Import at most {MAX_IMPORT_ROWS:,} rows at a time.")
    return found


@app.post("/api/import/trades")
@signed_in
def import_trades():
    """Rows from a CSV file, or a whole backup file from this version or the first one."""
    data = body()
    tz = ZoneInfo(g.user["timezone"])
    cleaned, problems, seen = [], [], {}
    for index, item in enumerate(import_rows(data, "trades"), start=1):
        try:
            trade = trade_input.clean_trade(item, tz)
            if trade_input.is_old_api_sync(item):
                for field in ("entry_time", "exit_time"):
                    trade[field] = trade_input.old_time_to_local(trade[field], tz)
            trade["id"] = trade_input.text(item.get("id"), "Id", 64) or trade_input.content_id(trade, seen)
            trade["external_ref_id"] = trade_input.fill_pair_ref(item.get("external_ref_id"))
            trade["strategy"] = trade_input.text(item.get("strategy"), "Strategy", 60)
            cleaned.append(trade)
        except InputError as error:
            problems.append({"row": index, "problem": str(error)})

    saved = [s for s in import_rows(data, "strategies") if isinstance(s, dict)]
    rules = {trade_input.text(s.get("name"), "Strategy", 60): trade_input.text(s.get("rules"), "Rules", 5000) for s in saved}
    names = {t["strategy"] for t in cleaned} | set(rules)
    known = {s["name"].casefold() for s in db.strategies(conn(), g.user["id"])}
    ids = db.strategy_ids_by_name(conn(), g.user["id"], sorted(names - {""}))
    for name, text in rules.items():
        if name and text and name.casefold() not in known:
            db.run(conn(), "UPDATE journal_strategies SET rules = %s WHERE id = %s", (text, ids[name.casefold()]))
    for trade in cleaned:
        trade["strategy_id"] = ids.get(trade["strategy"].casefold())

    imported = db.add_trades(conn(), g.user["id"], cleaned)
    conn().commit()
    return jsonify({
        "imported": imported, "already_there": len(cleaned) - imported,
        "problems": problems[:20], "problem_count": len(problems),
    })


@app.post("/api/import/fills")
@signed_in
def import_fills():
    """Fills from a Delta Exchange CSV file, paired into trades the same way as a sync."""
    tz = ZoneInfo(g.user["timezone"])
    fills, problems = [], []
    for index, item in enumerate(import_rows(body(), "fills"), start=1):
        try:
            if not isinstance(item, dict):
                raise InputError("That is not a fill.")
            fills.append({
                "symbol": trade_input.text(item.get("symbol"), "Contract", 50, required=True).upper(),
                "side": trade_input.direction(item.get("side")),
                "price": float(trade_input.number(item.get("price"), "Price", required=True)),
                "size": float(trade_input.number(item.get("size"), "Size", required=True, positive=True)),
                "fee": float(trade_input.number(item.get("fee"), "Fees") or 0),
                "time": trade_input.moment(item.get("time"), "Time", tz, required=True, keep_fraction=True),
                "id": trade_input.text(item.get("id"), "Fill ID", 80, required=True),
            })
        except InputError as error:
            problems.append({"row": index, "problem": str(error)})
    found = delta_sync.match_fills_to_trades(fills, "Imported from a Delta fills file")
    imported = db.add_trades(conn(), g.user["id"], found)
    conn().commit()
    return jsonify({
        "imported": imported, "already_there": len(found) - imported,
        "problems": problems[:20], "problem_count": len(problems),
    })


@app.get("/api/export")
@signed_in
def export():
    saved = db.strategies(conn(), g.user["id"])
    names = {s["id"]: s["name"] for s in saved}
    found = db.trades(conn(), g.user)
    for trade in found:
        trade["strategy"] = names.get(trade.pop("strategy_id"), "")
        del trade["session"], trade["source"]
    return jsonify({
        "version": "2.0",
        "strategies": [{"name": s["name"], "rules": s["rules"]} for s in saved],
        "trades": found,
    })


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(config.os.environ.get("PORT") or 5000), debug=config.flag("DEBUG"))
