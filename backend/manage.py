"""Set up and look after the journal. Run 'python backend/manage.py --help' for the commands."""
import argparse
import getpass
import random
import secrets
import sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from cryptography.fernet import Fernet
from werkzeug.security import generate_password_hash

import config
import db
import trade_input


def setup(_args):
    """Create the two secret keys in .env and any missing tables."""
    new_keys = {
        "SECRET_KEY": lambda: secrets.token_urlsafe(48),
        "ENCRYPTION_KEY": lambda: Fernet.generate_key().decode(),
    }
    missing = [name for name in new_keys if not config.os.environ.get(name)]
    if missing:
        existing = config.ENV_FILE.read_text(encoding="utf-8") if config.ENV_FILE.exists() else ""
        with config.ENV_FILE.open("a", encoding="utf-8") as env:
            if existing and not existing.endswith("\n"):
                env.write("\n")
            for name in missing:
                env.write(f"{name}={new_keys[name]()}\n")
        print(f"Added {' and '.join(missing)} to {config.ENV_FILE}. Keep a private copy of that file.")
    db.create_schema()
    print("The database is ready. Tables from the first version were not changed.")


def find_user(conn, email):
    user = db.user_by_email(conn, email.strip().lower())
    if not user:
        sys.exit(f"There is no account for {email}. Create it on the site first.")
    return user


def old_table(conn, name):
    return db.row(
        conn, "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = %s AND table_name = %s",
        (config.database_name(), name),
    )


def import_old(args):
    """Copy trades and the Delta key from the first version into one account."""
    conn = db.connect()
    user = find_user(conn, args.email)
    if not old_table(conn, "trades"):
        sys.exit("There is no 'trades' table from the first version in this database.")
    tz = ZoneInfo(user["timezone"])
    old = db.rows(conn, "SELECT * FROM trades")
    # Some copies of the first version also saved a strategy name and a review with each trade.
    names = {(trade.get("strategy") or "").strip()[:60] for trade in old} - {""}
    ids = db.strategy_ids_by_name(conn, user["id"], sorted(names))
    for trade in old:
        trade["strategy_id"] = ids.get((trade.get("strategy") or "").strip()[:60].casefold())
        if trade_input.is_old_api_sync(trade):
            trade["entry_time"] = trade_input.old_time_to_local(trade["entry_time"], tz)
            trade["exit_time"] = trade_input.old_time_to_local(trade["exit_time"], tz)
        trade["external_ref_id"] = trade_input.fill_pair_ref(trade["external_ref_id"])
        trade["direction"] = trade["direction"].upper()
        trade["fees"] = trade["fees"] or 0
        trade["mistakes"] = trade["mistakes"] or ""
    copied = db.add_trades(conn, user["id"], old)

    if old_table(conn, "settings") and not user["delta_key"]:
        saved = db.row(conn, "SELECT api_key, api_secret, api_url FROM settings WHERE id = 1")
        if saved and saved["api_key"] and saved["api_secret"]:
            db.run(
                conn, "UPDATE journal_users SET delta_key = %s, delta_secret = %s, delta_url = %s WHERE id = %s",
                (config.encrypt(saved["api_key"]), config.encrypt(saved["api_secret"]), saved["api_url"], user["id"]),
            )
            print("Copied the Delta Exchange key, now encrypted.")
    conn.commit()
    conn.close()
    print(f"Copied {copied} of {len(old)} old trades to {user['email']}. The other {len(old) - copied} were already there.")


def reset_password(args):
    """Set a new password for someone who forgot theirs."""
    conn = db.connect()
    user = find_user(conn, args.email)
    password = getpass.getpass("New password: ")
    if len(password) < 8:
        sys.exit("Use at least 8 characters.")
    if password != getpass.getpass("Same password again: "):
        sys.exit("The two passwords are different. Nothing changed.")
    db.set_password(conn, user["id"], generate_password_hash(password))
    conn.commit()
    conn.close()
    print(f"Changed the password for {user['email']} and signed them out everywhere.")


SAMPLE_STRATEGIES = {
    "Breakout": ("Enter on a close above the range with rising volume. Stop under the range.", 0.52, 2.0),
    "Pullback": ("Wait for the trend, then buy the first retest of the 20-period average.", 0.58, 1.6),
    "Range fade": ("Sell the top of a quiet range, buy the bottom. No trades around news.", 0.41, 1.1),
}
SAMPLE_ASSETS = {"BTCUSD": (92000, 0.05), "ETHUSD": (3300, 1.2), "SOLUSD": (180, 20)}
SAMPLE_MISTAKES = ["FOMO", "Early Exit", "Late Entry", "Revenge Trading", "No Stop Loss"]


def sample_trades(tz, count=160):
    pick = random.Random(7)
    now = datetime.now(tz).replace(tzinfo=None, microsecond=0)
    for index in range(count):
        entry_time = now - timedelta(days=pick.uniform(0.6, 150))
        name = pick.choice(list(SAMPLE_STRATEGIES))
        _, win_rate, reward = SAMPLE_STRATEGIES[name]
        asset, (base, size) = pick.choice(list(SAMPLE_ASSETS.items()))
        entry = round(base * pick.uniform(0.9, 1.1), 2)
        risk = entry * pick.uniform(0.004, 0.012)
        sign = pick.choice([1, -1])
        mistake = pick.choice(SAMPLE_MISTAKES) if pick.random() < 0.25 else ""
        won = pick.random() < win_rate - (0.2 if mistake else 0)
        result = reward * pick.uniform(0.6, 1.1) if won else -pick.uniform(0.7, 1.15)
        exit_price = round(entry + sign * risk * result, 2)
        quantity = round(size * pick.uniform(0.5, 1.5), 4)
        fees = round(entry * quantity * 0.001, 2)
        yield {
            "id": f"sample_{index}", "asset": asset, "direction": "LONG" if sign > 0 else "SHORT",
            "entry_time": entry_time, "exit_time": min(now, entry_time + timedelta(minutes=pick.randint(8, 700))),
            "entry_price": entry, "exit_price": exit_price, "size": quantity,
            "stop_loss": None if mistake == "No Stop Loss" else round(entry - sign * risk, 2),
            "target_price": round(entry + sign * risk * reward, 2),
            "realized_pnl": round(sign * (exit_price - entry) * quantity - fees, 2), "fees": fees,
            "mistakes": mistake or ("Proper Execution" if won else ""), "notes": "Sample trade", "strategy": name,
        }


def sample_data(args):
    """Fill an account with made-up trades to look around, or remove them again."""
    conn = db.connect()
    user = find_user(conn, args.email)
    if args.remove:
        removed, _ = db.run(
            conn, "DELETE FROM journal_trades WHERE user_id = %s AND id LIKE 'sample\\_%'", (user["id"],)
        )
        print(f"Removed {removed} sample trades.")
    else:
        ids = db.strategy_ids_by_name(conn, user["id"], SAMPLE_STRATEGIES)
        for name, (rules, _, _) in SAMPLE_STRATEGIES.items():
            db.run(
                conn, "UPDATE journal_strategies SET rules = %s WHERE id = %s AND rules = ''", (rules, ids[name.casefold()])
            )
        made = [{**t, "strategy_id": ids[t["strategy"].casefold()]} for t in sample_trades(ZoneInfo(user["timezone"]))]
        print(f"Added {db.add_trades(conn, user['id'], made)} sample trades. Add --remove to take them out again.")
    conn.commit()
    conn.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, metavar="command")
    for name, action, needs_email in [
        ("setup", setup, False), ("import-old", import_old, True),
        ("reset-password", reset_password, True), ("sample-data", sample_data, True),
    ]:
        command = commands.add_parser(name, help=action.__doc__, description=action.__doc__)
        command.set_defaults(action=action)
        if needs_email:
            command.add_argument("email", help="the account's email address")
        if name == "sample-data":
            command.add_argument("--remove", action="store_true", help="remove the sample trades")
    args = parser.parse_args()
    args.action(args)


if __name__ == "__main__":
    main()
