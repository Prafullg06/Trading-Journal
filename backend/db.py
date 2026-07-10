import os
import mysql.connector
from mysql.connector import errorcode
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

# Validate that all required database configuration settings are present
missing_env = [var for var in ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD'] if not os.environ.get(var)]
if missing_env:
    raise RuntimeError(
        f"Database configuration error: Missing environment variables: {', '.join(missing_env)}. "
        f"Please verify they are set in your local .env file."
    )

DB_CONFIG = {
    'host': os.environ.get('DB_HOST'),
    'port': int(os.environ.get('DB_PORT')),
    'user': os.environ.get('DB_USER'),
    'password': os.environ.get('DB_PASSWORD'),
    'use_pure': True,
    'connection_timeout': 10,
    'read_timeout': 15,
    'write_timeout': 15,
    'ssl_disabled': True
}

DB_NAME = os.environ.get('DB_NAME', 'trading_journal')


def get_db_connection(include_db=True):
    config = DB_CONFIG.copy()
    if include_db:
        config['database'] = DB_NAME
    return mysql.connector.connect(**config)


def init_db():
    conn = None
    cursor = None
    
    # 1. Fast Path: Check if database and tables are already initialized
    try:
        conn = get_db_connection(include_db=True)
        cursor = conn.cursor()
        cursor.execute("SHOW TABLES")
        raw_tables = cursor.fetchall()
        tables = [r[0] for r in raw_tables]
        if 'settings' in tables and 'trades' in tables:
            print("Database tables already initialized. Skipping initialization DDL.")
            return
    except mysql.connector.Error:
        # Fall through to full initialization if database or tables don't exist
        pass
    finally:
        if cursor:
            try:
                cursor.close()
            except Exception:
                pass
        if conn:
            try:
                conn.close()
            except Exception:
                pass

    # 2. Slow Path: Full database and table creation
    print("Database or tables not found. Running full schema initialization...")
    conn = None
    cursor = None
    try:
        # Connect without database first to create and select it
        conn = get_db_connection(include_db=False)
        cursor = conn.cursor(buffered=True)
        cursor.execute(f"CREATE DATABASE IF NOT EXISTS {DB_NAME}")
        cursor.execute(f"USE {DB_NAME}")

        # Schema verification: drop settings if it has old column names (e.g., delta_api_key)
        try:
            cursor.execute("SELECT api_key FROM settings LIMIT 1")
            cursor.fetchall()
        except mysql.connector.Error:
            print("Schema mismatch in settings table. Dropping to recreate.")
            cursor.execute("DROP TABLE IF EXISTS settings")

        # Schema verification: drop trades if it has integer ID format
        try:
            cursor.execute("DESCRIBE trades")
            columns = cursor.fetchall()
            id_col = [c for c in columns if c[0] == 'id']
            if id_col and 'int' in id_col[0][1].lower():
                print("Schema mismatch in trades table. Dropping to recreate.")
                cursor.execute("DROP TABLE IF EXISTS trades")
        except mysql.connector.Error:
            pass

        # Create settings table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS settings (
                id INT PRIMARY KEY AUTO_INCREMENT,
                api_key VARCHAR(255) DEFAULT '',
                api_secret VARCHAR(255) DEFAULT '',
                api_url VARCHAR(255) DEFAULT 'https://api.india.delta.exchange',
                cors_proxy VARCHAR(255) DEFAULT ''
            )
        """)

        # Check if default setting row exists, if not insert it
        cursor.execute("SELECT COUNT(*) FROM settings WHERE id = 1")
        if cursor.fetchone()[0] == 0:
            cursor.execute("""
                INSERT INTO settings (id, api_key, api_secret, api_url, cors_proxy)
                VALUES (1, '', '', 'https://api.india.delta.exchange', '')
            """)
            conn.commit()

        # Create trades table
        # Columns map directly to trade structure
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS trades (
                id VARCHAR(50) PRIMARY KEY,
                asset VARCHAR(50) NOT NULL,
                direction VARCHAR(10) NOT NULL,
                entry_time DATETIME NOT NULL,
                exit_time DATETIME,
                entry_price DECIMAL(20, 8) NOT NULL,
                exit_price DECIMAL(20, 8),
                size DECIMAL(20, 8) NOT NULL,
                realized_pnl DECIMAL(20, 8),
                fees DECIMAL(20, 8) DEFAULT 0.0,
                mistakes VARCHAR(255) DEFAULT '',
                notes TEXT,
                external_ref_id VARCHAR(255) UNIQUE
            )
        """)
        conn.commit()
        print("Database and tables initialized successfully.")
    except mysql.connector.Error as err:
        print(f"Failed creating/selecting database: {err}")
        raise err
    finally:
        if cursor:
            try:
                cursor.close()
            except Exception:
                pass
        if conn:
            try:
                conn.close()
            except Exception:
                pass

def get_settings():
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    cursor.execute("SELECT api_key, api_secret, api_url, cors_proxy FROM settings WHERE id = 1")
    row = cursor.fetchone()
    cursor.close()
    conn.close()
    return row

def save_settings(api_key, api_secret, api_url, cors_proxy):
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        UPDATE settings 
        SET api_key = %s, api_secret = %s, api_url = %s, cors_proxy = %s 
        WHERE id = 1
    """, (api_key, api_secret, api_url, cors_proxy))
    conn.commit()
    cursor.close()
    conn.close()


def get_all_trades():
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    cursor.execute("SELECT * FROM trades ORDER BY entry_time DESC")
    rows = cursor.fetchall()
    # Convert Decimals and Datetime fields to JSON serializable objects
    for row in rows:
        if row['entry_time']:
            row['entry_time'] = row['entry_time'].strftime('%Y-%m-%d %H:%M:%S')
        if row['exit_time']:
            row['exit_time'] = row['exit_time'].strftime('%Y-%m-%d %H:%M:%S')
        for key in ['entry_price', 'exit_price', 'size', 'realized_pnl', 'fees']:
            if row[key] is not None:
                row[key] = float(row[key])
    cursor.close()
    conn.close()
    return rows

def insert_or_update_trade(trade):
    conn = get_db_connection()
    cursor = conn.cursor()
    
    # We use INSERT ... ON DUPLICATE KEY UPDATE so that we can upsert manual logs and synced logs
    cursor.execute("""
        INSERT INTO trades (id, asset, direction, entry_time, exit_time, entry_price, exit_price, size, realized_pnl, fees, mistakes, notes, external_ref_id)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE
            asset = VALUES(asset),
            direction = VALUES(direction),
            entry_time = VALUES(entry_time),
            exit_time = VALUES(exit_time),
            entry_price = VALUES(entry_price),
            exit_price = VALUES(exit_price),
            size = VALUES(size),
            realized_pnl = VALUES(realized_pnl),
            fees = VALUES(fees),
            mistakes = VALUES(mistakes),
            notes = VALUES(notes),
            external_ref_id = VALUES(external_ref_id)
    """, (
        trade['id'],
        trade['asset'],
        trade['direction'],
        trade['entry_time'],
        trade.get('exit_time'),
        trade['entry_price'],
        trade.get('exit_price'),
        trade['size'],
        trade.get('realized_pnl'),
        trade.get('fees', 0.0),
        trade.get('mistakes', ''),
        trade.get('notes', ''),
        trade.get('external_ref_id')
    ))
    conn.commit()
    cursor.close()
    conn.close()

def delete_trade(trade_id):
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM trades WHERE id = %s", (trade_id,))
    conn.commit()
    cursor.close()
    conn.close()

def clear_all_trades():
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM trades")
    conn.commit()
    cursor.close()
    conn.close()
