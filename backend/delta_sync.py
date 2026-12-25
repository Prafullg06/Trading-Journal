"""Reads fills from Delta Exchange and pairs them into trades."""
import hashlib
import hmac
import time

import requests

# Only these hosts are ever contacted, because the address comes from the user's settings.
API_URLS = [
    "https://api.india.delta.exchange",
    "https://api.delta.exchange",
    "https://testnet-api.delta.exchange",
    "https://cdn-ind.testnet.deltaex.org",
]
FILLS_PATH = "/v2/fills"
PAGE_SIZE = 50  # The most Delta allows
MAX_FILLS = 10000


class DeltaError(Exception):
    """The message is written for the person using the site."""


def get_signature(secret, method, timestamp, path, query_string="", body=""):
    query = f"?{query_string}" if query_string else ""
    message = f"{method}{timestamp}{path}{query}{body}"
    return hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()


def fetch_page(api_key, api_secret, api_url, after=None):
    """One page of fills, newest first, and the cursor for the next page. Also used to check a key."""
    if api_url not in API_URLS:
        raise DeltaError("Choose one of the listed Delta Exchange regions.")
    query = f"page_size={PAGE_SIZE}" + (f"&after={after}" if after else "")
    timestamp = str(int(time.time()))
    headers = {
        "api-key": api_key,
        "timestamp": timestamp,
        "signature": get_signature(api_secret, "GET", timestamp, FILLS_PATH, query),
        "Accept": "application/json",
    }
    try:
        response = requests.get(f"{api_url}{FILLS_PATH}?{query}", headers=headers, timeout=15, allow_redirects=False)
    except requests.RequestException:
        raise DeltaError("Couldn't reach Delta Exchange. Check the connection and try again.")
    try:
        data = response.json()
    except ValueError:
        data = {}
    if response.status_code != 200 or not data.get("success"):
        error = data.get("error")
        code = error.get("code") if isinstance(error, dict) else error
        raise DeltaError(
            f"Delta Exchange refused the request ({code or response.status_code}). "
            "Check the API key, its permissions and its allowed IP addresses."
        )
    return data.get("result") or [], (data.get("meta") or {}).get("after")


def fetch_delta_fills(api_key, api_secret, api_url):
    fills, after = [], None
    while len(fills) < MAX_FILLS:
        page, after = fetch_page(api_key, api_secret, api_url, after)
        fills.extend(page)
        if not page or not after:
            break
    return fills[:MAX_FILLS]


def api_fill(fill, parse_time):
    """A fill from /v2/fills. Sizes there are in contracts, so multiply by the contract value."""
    contract_value = float((fill.get("product") or {}).get("contract_value") or 1)
    return {
        "symbol": fill.get("product_symbol") or fill.get("symbol"),
        "side": str(fill.get("side", "")).upper(),
        "price": float(fill.get("price") or 0),
        "size": float(fill.get("size") or 0) * contract_value,
        "fee": float(fill.get("commission") or fill.get("fee") or 0),
        "time": parse_time(fill.get("created_at")),
        "id": fill.get("id"),
    }


def match_fills_to_trades(fills, origin):
    """Pairs opening and closing fills first-in, first-out. Each pair becomes one trade."""
    # Exchanges list the newest fill first. Turn that round before the stable sort,
    # so fills in the same second keep the order they happened in.
    fills = [f for f in fills if f["symbol"] and f["size"] > 0]
    if len(fills) > 1 and fills[0]["time"] >= fills[-1]["time"]:
        fills.reverse()
    fills.sort(key=lambda f: f["time"])

    by_symbol = {}
    for fill in fills:
        by_symbol.setdefault(fill["symbol"], []).append(fill)

    completed = []
    for symbol, symbol_fills in by_symbol.items():
        open_fills, direction = [], None
        for fill in symbol_fills:
            side = "LONG" if fill["side"] in ("BUY", "LONG") else "SHORT"
            if not open_fills or side == direction:
                open_fills.append({**fill, "left": fill["size"]})
                direction = side
                continue

            to_close = fill["size"]
            while open_fills and to_close > 1e-12:
                opened = open_fills[0]
                matched = min(opened["left"], to_close)
                opened["left"] -= matched
                to_close -= matched
                if opened["left"] <= 1e-12:
                    open_fills.pop(0)

                move = fill["price"] - opened["price"]
                gross = (move if direction == "LONG" else -move) * matched
                fees = opened["fee"] * matched / opened["size"] + fill["fee"] * matched / fill["size"]
                ref = f"delta_{opened['id']}_{fill['id']}"
                completed.append({
                    "id": "dt_" + hashlib.sha256(ref.encode()).hexdigest()[:24],
                    "asset": symbol,
                    "direction": direction,
                    "entry_time": opened["time"].replace(microsecond=0),
                    "exit_time": fill["time"].replace(microsecond=0),
                    "entry_price": opened["price"],
                    "exit_price": fill["price"],
                    "size": round(matched, 8),
                    "realized_pnl": round(gross - fees, 8),
                    "fees": round(fees, 8),
                    "mistakes": "",
                    "notes": f"{origin} (fills {opened['id']} and {fill['id']})",
                    "external_ref_id": ref,
                })

            if to_close > 1e-12:  # The fill closed the position and opened the other way
                open_fills.append({**fill, "left": to_close})
                direction = side
    return completed
