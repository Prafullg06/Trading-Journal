import sys
import os
import random
import time
from datetime import datetime, timedelta

# Add backend directory to path to use db module
sys.path.append(os.path.join(os.path.dirname(__file__), 'backend'))
import db

def generate_2025_trades(count=150):
    print(f"Initializing database...")
    try:
        db.init_db()
    except Exception as e:
        print(f"Error initializing db: {e}")
        return

    print(f"Generating {count} mock trades for the year 2025...")
    
    assets = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "AVAXUSDT"]
    directions = ["LONG", "SHORT"]
    mistakes_pool = ["FOMO", "Overtrading", "Chasing Pump", "No Stop Loss", "Early Exit", "Late Entry", "Over-leveraging", "Revenge Trading", "Proper Execution", ""]
    
    # 2025 start and end times
    start_2025 = datetime(2025, 1, 1, 0, 0, 0)
    end_2025 = datetime(2025, 12, 31, 23, 59, 59)
    total_seconds_in_2025 = int((end_2025 - start_2025).total_seconds())
    
    imported_count = 0
    for i in range(count):
        # Pick a random time in 2025
        random_offset = random.randint(0, total_seconds_in_2025)
        entry_time = start_2025 + timedelta(seconds=random_offset)
        
        # duration between 10 minutes and 24 hours
        duration = random.randint(600, 86400)
        exit_time = entry_time + timedelta(seconds=duration)
        
        entry_time_str = entry_time.strftime('%Y-%m-%d %H:%M:%S')
        exit_time_str = exit_time.strftime('%Y-%m-%d %H:%M:%S')
        
        asset = random.choice(assets)
        direction = random.choice(directions)
        
        # Base prices
        if asset == "BTCUSDT":
            base_price = 45000.0 + random.uniform(-10000, 20000) # BTC price range in 2025 simulation
            size = round(random.uniform(0.01, 0.5), 4)
        elif asset == "ETHUSDT":
            base_price = 2800.0 + random.uniform(-500, 1000)
            size = round(random.uniform(0.1, 5.0), 3)
        elif asset == "SOLUSDT":
            base_price = 110.0 + random.uniform(-30, 80)
            size = round(random.uniform(1.0, 50.0), 2)
        else:
            base_price = 1.0 + random.uniform(-0.3, 0.8)
            size = round(random.uniform(10.0, 500.0), 1)
            
        price_change_pct = random.uniform(-0.04, 0.05) # -4% to +5%
        entry_price = round(base_price, 2)
        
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
        
        trade_id = f"mock_2025_{i}_{random.randint(1000, 9999)}"
        ref_id = f"mock_ref_2025_{i}_{random.randint(10000, 99999)}"
        
        trade_data = {
            "id": trade_id,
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
            "notes": f"Simulated 2025 trade #{i+1} (holding: {duration // 60}m)",
            "external_ref_id": ref_id
        }
        
        try:
            db.insert_or_update_trade(trade_data)
            imported_count += 1
        except Exception as e:
            print(f"Failed to insert trade {trade_id}: {e}")
            
    print(f"Successfully generated and inserted {imported_count} mock trades for the year 2025.")

if __name__ == "__main__":
    count = 150
    if len(sys.argv) > 1:
        try:
            count = int(sys.argv[1])
        except ValueError:
            pass
    generate_2025_trades(count)
