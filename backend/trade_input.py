"""Turns trade data from forms, CSV files and backups into rows that are safe to store."""
import hashlib
import re
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

LIMIT = Decimal(10) ** 15


class InputError(ValueError):
    """The message is written for the person using the site."""


def number(value, label, required=False, positive=False):
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise InputError(f"{label} is missing.")
        return None
    try:
        result = Decimal(str(value).replace(",", "").strip())
    except InvalidOperation:
        raise InputError(f"{label} must be a number.")
    if not result.is_finite() or abs(result) >= LIMIT:
        raise InputError(f"{label} must be a normal number.")
    if positive and result <= 0:
        raise InputError(f"{label} must be more than zero.")
    return result


def text(value, label, limit, required=False):
    result = str(value or "").strip()
    if required and not result:
        raise InputError(f"{label} is missing.")
    if len(result) > limit:
        raise InputError(f"{label} is too long (at most {limit} characters).")
    return result


def moment(value, label, tz, required=False, keep_fraction=False):
    """A date and time in the user's own time zone. A value with an offset is converted to it."""
    raw = str(value or "").strip()
    if not raw:
        if required:
            raise InputError(f"{label} is missing.")
        return None
    cleaned = re.sub(r"\s+[A-Za-z][A-Za-z/_]*$", "", raw)          # "... +05:30 IST"
    cleaned = re.sub(r"\s+([+-]\d{2}:?\d{2})$", r"\1", cleaned)    # "12:00:00 +0530"
    try:
        result = datetime.fromisoformat(cleaned)
    except ValueError:
        raise InputError(f"{label} '{raw[:40]}' is not a date like 2026-06-10 14:30:00.")
    if result.tzinfo:
        result = result.astimezone(tz).replace(tzinfo=None)
    return result if keep_fraction else result.replace(microsecond=0)


def direction(value):
    word = str(value or "").strip().upper()
    if word in ("LONG", "BUY", "L", "B"):
        return "LONG"
    if word in ("SHORT", "SELL", "S"):
        return "SHORT"
    raise InputError("Direction must be long or short.")


def net_pnl(side, entry, exit_price, size, fees):
    move = exit_price - entry if side == "LONG" else entry - exit_price
    return move * size - fees


def clean_trade(data, tz):
    """Everything except id, strategy_id and external_ref_id, which depend on where it came from."""
    if not isinstance(data, dict):
        raise InputError("That is not a trade.")
    trade = {
        "asset": text(data.get("asset"), "Symbol", 50, required=True).upper(),
        "direction": direction(data.get("direction")),
        "entry_time": moment(data.get("entry_time"), "Entry time", tz, required=True),
        "exit_time": moment(data.get("exit_time"), "Exit time", tz),
        "entry_price": number(data.get("entry_price"), "Entry price", required=True, positive=True),
        "exit_price": number(data.get("exit_price"), "Exit price"),
        "size": number(data.get("size"), "Size", required=True, positive=True),
        "stop_loss": number(data.get("stop_loss"), "Stop loss", positive=True),
        "target_price": number(data.get("target_price"), "Target", positive=True),
        "realized_pnl": number(data.get("realized_pnl"), "Profit or loss"),
        "fees": number(data.get("fees"), "Fees") or Decimal(0),
        "mistakes": text(data.get("mistakes"), "Tags", 255),
        "notes": text(data.get("notes"), "Notes", 10000),
        "review": text(data.get("review"), "Review", 10000),
    }
    if trade["exit_time"] and trade["exit_time"] < trade["entry_time"]:
        raise InputError("Exit time is before entry time.")

    entry, stop, target = trade["entry_price"], trade["stop_loss"], trade["target_price"]
    is_long = trade["direction"] == "LONG"
    if stop is not None and (stop >= entry if is_long else stop <= entry):
        raise InputError(f"For a {'long' if is_long else 'short'} trade, the stop loss goes {'below' if is_long else 'above'} the entry price.")
    if target is not None and (target <= entry if is_long else target >= entry):
        raise InputError(f"For a {'long' if is_long else 'short'} trade, the target goes {'above' if is_long else 'below'} the entry price.")

    if trade["realized_pnl"] is None and trade["exit_price"] is not None:
        trade["realized_pnl"] = net_pnl(trade["direction"], entry, trade["exit_price"], trade["size"], trade["fees"])
    return trade


# --- Imports ---

OLD_REF = re.compile(r"^(delta_[^_]+_[^_]+)_[\d.e+-]+$")


def fill_pair_ref(ref):
    """Version 1 ended each reference with the size, which CSV and API imports wrote differently."""
    ref = str(ref or "").strip()[:190] or None
    match = OLD_REF.match(ref) if ref else None
    return match.group(1) if match else ref


def is_old_api_sync(data):
    """Version 1 stored trades synced through the API in UTC, and every other trade in local time."""
    return bool(OLD_REF.match(str(data.get("external_ref_id") or ""))) and str(
        data.get("notes") or ""
    ).startswith("Synced from Delta Exchange")


def old_time_to_local(value, tz):
    if not value:
        return value
    if not isinstance(value, datetime):
        value = datetime.fromisoformat(str(value))
    return value.replace(tzinfo=timezone.utc).astimezone(tz).replace(tzinfo=None)


def content_id(trade, seen):
    """The same row always gets the same id, so importing a file twice adds nothing."""
    parts = [str(trade[k].normalize() if isinstance(trade[k], Decimal) else trade[k]) for k in (
        "asset", "direction", "entry_time", "exit_time", "entry_price", "exit_price", "size", "realized_pnl",
    )]
    digest = hashlib.sha256("|".join(parts).encode()).hexdigest()[:24]
    seen[digest] = seen.get(digest, 0) + 1
    return f"im_{digest}_{seen[digest]}"
