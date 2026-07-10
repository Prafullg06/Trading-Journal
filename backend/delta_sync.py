import time
import requests
import hmac
import hashlib
from datetime import datetime
import random

def get_signature(secret, method, timestamp, path, query_string="", body=""):
    # Matching JS logic: prehash = method + timestamp + path + "?" + query_string
    if query_string:
        message = f"{method}{timestamp}{path}?{query_string}{body}"
    else:
        message = f"{method}{timestamp}{path}{body}"
    signature = hmac.new(secret.encode('utf-8'), message.encode('utf-8'), hashlib.sha256).hexdigest()
    return signature

def fetch_delta_fills(api_key, api_secret, api_url, limit=10000):
    # Retrieve all fills using cursor-based pagination up to the limit
    all_fills = []
    after_cursor = None
    page_size = 50 # Max page size allowed by Delta Exchange is 50
    max_pages = (limit + page_size - 1) // page_size
    
    path = "/v2/fills"
    
    for page in range(max_pages):
        query_params = [f"page_size={page_size}"]
        if after_cursor:
            query_params.append(f"after={after_cursor}")
            
        query_string = "&".join(query_params)
        timestamp = str(int(time.time()))
        
        signature = get_signature(api_secret, "GET", timestamp, path, query_string)
        
        headers = {
            "api-key": api_key,
            "timestamp": timestamp,
            "signature": signature,
            "Content-Type": "application/json"
        }
        
        base_url = api_url.rstrip('/')
        url = f"{base_url}{path}?{query_string}"
        
        response = requests.get(url, headers=headers, timeout=15)
        
        if response.status_code != 200:
            raise Exception(f"Exchange responded with status {response.status_code}: {response.text}")
            
        data = response.json()
        if not data.get("success"):
            raise Exception(data.get("error", {}).get("message", "Exchange API returned success = False"))
            
        page_fills = data.get("result", [])
        if not page_fills:
            break
            
        all_fills.extend(page_fills)
        
        if len(all_fills) >= limit:
            all_fills = all_fills[:limit]
            break
            
        # Look for the cursor to the next page
        meta = data.get("meta", {})
        after_cursor = meta.get("after")
        if not after_cursor:
            break
            
    return all_fills

def match_fills_to_trades(fills):
    if not fills:
        return []
        
    # Group fills by symbol
    fills_by_symbol = {}
    for fill in fills:
        # Delta Exchange uses product_symbol in /v2/fills response
        sym = fill.get("product_symbol") or fill.get("symbol")
        if not sym:
            continue
        if sym not in fills_by_symbol:
            fills_by_symbol[sym] = []
        fills_by_symbol[sym].append(fill)
        
    completed_trades = []
    
    for sym, sym_fills in fills_by_symbol.items():
        # Sort chronologically by created_at string (ISO-8601 strings are sortable)
        sym_fills.sort(key=lambda x: x.get("created_at", ""))
        
        position_queue = []
        current_direction = None # "LONG" or "SHORT"
        
        for fill in sym_fills:
            side = fill.get("side", "").upper() # "BUY" or "SELL"
            price = float(fill.get("price", 0))
            
            # Fetch contract value (default to 1.0 for spots or if missing)
            contract_value = float(fill.get("product", {}).get("contract_value", 1.0) or 1.0)
            size = float(fill.get("size", 0)) * contract_value
            
            # Delta API uses commission instead of fee
            fee = float(fill.get("commission") or fill.get("fee") or 0.0)
            fill_id = fill.get("id")
            
            # Format datetime: created_at is an ISO string e.g. "2026-06-04T12:29:56.501424Z"
            created_at_str = fill.get("created_at", "")
            if "T" in created_at_str:
                fill_time = created_at_str.replace("T", " ").split(".")[0].rstrip("Z")
            else:
                fill_time = created_at_str
            
            fill_dir = "LONG" if side == "BUY" else "SHORT"
            
            if not position_queue:
                position_queue.append({
                    "price": price,
                    "size": size,
                    "original_size": size,
                    "fee": fee,
                    "time": fill_time,
                    "id": fill_id
                })
                current_direction = fill_dir
                continue
                
            if fill_dir == current_direction:
                # Scale in
                position_queue.append({
                    "price": price,
                    "size": size,
                    "original_size": size,
                    "fee": fee,
                    "time": fill_time,
                    "id": fill_id
                })
            else:
                # Close / scale out
                remaining_close_size = size
                close_size_for_fees = size
                
                while position_queue and remaining_close_size > 0:
                    open_fill = position_queue[0]
                    open_size = open_fill["size"]
                    matched_size = 0.0
                    
                    if open_size <= remaining_close_size:
                        matched_size = open_size
                        position_queue.pop(0)
                        remaining_close_size -= matched_size
                    else:
                        matched_size = remaining_close_size
                        open_fill["size"] -= matched_size
                        remaining_close_size = 0
                        
                    # P&L Calculation
                    entry_price = open_fill["price"]
                    exit_price = price
                    pnl = 0.0
                    
                    if current_direction == "LONG":
                        pnl = (exit_price - entry_price) * matched_size
                    else:
                        pnl = (entry_price - exit_price) * matched_size
                        
                    # Proportional fees distribution using original order size
                    prop_open_fee = open_fill["fee"] * (matched_size / open_fill["original_size"]) if open_fill["original_size"] > 0 else 0.0
                    prop_close_fee = fee * (matched_size / close_size_for_fees) if close_size_for_fees > 0 else 0.0
                    total_fees = prop_open_fee + prop_close_fee
                    net_pnl = pnl - total_fees
                    
                    ref_id = f"delta_{open_fill['id']}_{fill_id}_{matched_size}"
                    
                    # Generate deterministic ID mapping
                    rand_suffix = ''.join(random.choices('abcdefghijklmnopqrstuvwxyz0123456789', k=5))
                    trade_id = f"dt_{int(time.time())}_{rand_suffix}"
                    
                    completed_trades.append({
                        "id": trade_id,
                        "asset": sym,
                        "direction": current_direction,
                        "entry_time": open_fill["time"],
                        "exit_time": fill_time,
                        "entry_price": entry_price,
                        "exit_price": exit_price,
                        "size": matched_size,
                        "realized_pnl": net_pnl,
                        "fees": total_fees,
                        "mistakes": "",
                        "notes": f"Synced from Delta Exchange (Fills: {open_fill['id']} -> {fill_id})",
                        "external_ref_id": ref_id
                    })
                    
                if remaining_close_size > 0:
                    position_queue.append({
                        "price": price,
                        "size": remaining_close_size,
                        "original_size": remaining_close_size,
                        "fee": fee * (remaining_close_size / close_size_for_fees) if close_size_for_fees > 0 else 0.0,
                        "time": fill_time,
                        "id": fill_id
                    })
                    current_direction = fill_dir
                    
    return completed_trades

def get_mock_delta_trades():
    # Return 500 mock trades if user puts "mock" or "demo" as key
    now_epoch = int(time.time())
    trades_list = []
    
    assets = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "AVAXUSDT"]
    directions = ["LONG", "SHORT"]
    mistakes_pool = ["FOMO", "Overtrading", "Chasing Pump", "No Stop Loss", "Early Exit", "Late Entry", "Over-leveraging", "Revenge Trading", "Proper Execution", ""]
    
    # Generate 500 trades
    for i in range(500):
        # entry time between 30 days ago and now
        offset_seconds = random.randint(3600, 86400 * 30)
        entry_time_epoch = now_epoch - offset_seconds
        
        # duration between 5 minutes and 12 hours
        duration = random.randint(300, 3600 * 12)
        exit_time_epoch = entry_time_epoch + duration
        
        entry_time_str = datetime.fromtimestamp(entry_time_epoch).strftime('%Y-%m-%d %H:%M:%S')
        exit_time_str = datetime.fromtimestamp(exit_time_epoch).strftime('%Y-%m-%d %H:%M:%S')
        
        asset = random.choice(assets)
        direction = random.choice(directions)
        
        # Base prices
        if asset == "BTCUSDT":
            base_price = 65000.0
            size = round(random.uniform(0.01, 0.5), 4)
        elif asset == "ETHUSDT":
            base_price = 3500.0
            size = round(random.uniform(0.1, 5.0), 3)
        elif asset == "SOLUSDT":
            base_price = 150.0
            size = round(random.uniform(1.0, 50.0), 2)
        else:
            base_price = 1.5
            size = round(random.uniform(10.0, 500.0), 1)
            
        price_change_pct = random.uniform(-0.03, 0.04) # -3% to +4%
        entry_price = round(base_price * random.uniform(0.95, 1.05), 2)
        
        if direction == "LONG":
            exit_price = round(entry_price * (1 + price_change_pct), 2)
            pnl = (exit_price - entry_price) * size
        else:
            exit_price = round(entry_price * (1 - price_change_pct), 2)
            pnl = (entry_price - exit_price) * size
            
        fees = round(pnl * 0.05 if pnl > 0 else abs(pnl) * 0.02, 2)
        if fees < 0.1:
            fees = 0.5
            
        realized_pnl = round(pnl - fees, 2)
        
        mistake = random.choice(mistakes_pool)
        
        trades_list.append({
            "id": f"mock_dt_500_{i}",
            "asset": asset,
            "direction": direction,
            "entry_time": entry_time_str,
            "exit_time": exit_time_str,
            "entry_price": entry_price,
            "exit_price": exit_price,
            "size": size,
            "realized_pnl": realized_pnl,
            "fees": fees,
            "mistakes": mistake,
            "notes": f"Simulated Delta sync trade #{i+1} (holding: {duration // 60}m)",
            "external_ref_id": f"mock_ref_500_{i}"
        })
        
    # Sort chronologically by entry_time
    trades_list.sort(key=lambda x: x["entry_time"], reverse=True)
    return trades_list
