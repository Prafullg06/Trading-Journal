from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
import db
import delta_sync
import os

app = Flask(__name__, static_folder="../frontend", static_url_path="")
CORS(app)



@app.route("/")
def index():
    return app.send_static_file("index.html")

@app.route("/api/health")
def health():
    try:
        conn = db.get_db_connection()
        conn.ping(reconnect=True)
        conn.close()
        return jsonify({"status": "healthy", "database": "connected"})
    except Exception as e:
        return jsonify({"status": "unhealthy", "database": "disconnected", "error": str(e)}), 500

@app.route("/api/settings", methods=["GET", "POST"])
def settings_handler():
    if request.method == "GET":
        try:
            row = db.get_settings()
            return jsonify({
                "success": True,
                "apiKey": row.get("api_key", ""),
                "apiSecret": row.get("api_secret", ""),
                "apiUrl": row.get("api_url", "https://api.india.delta.exchange"),
                "corsProxy": row.get("cors_proxy", "")
            })
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 500
    else:
        try:
            data = request.json
            db.save_settings(
                data.get("apiKey", ""),
                data.get("apiSecret", ""),
                data.get("apiUrl", "https://api.india.delta.exchange"),
                data.get("corsProxy", "")
            )
            return jsonify({"success": True, "message": "Settings saved successfully."})
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 500

@app.route("/api/trades", methods=["GET", "POST"])
def trades_handler():
    if request.method == "GET":
        try:
            trades = db.get_all_trades()
            return jsonify({"success": True, "trades": trades})
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 500
    else:
        try:
            trade_data = request.json
            db.insert_or_update_trade(trade_data)
            return jsonify({"success": True, "message": "Trade logged successfully."})
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 500

@app.route("/api/trades/<trade_id>", methods=["DELETE"])
def delete_trade_handler(trade_id):
    try:
        db.delete_trade(trade_id)
        return jsonify({"success": True, "message": "Trade deleted successfully."})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route("/api/sync", methods=["POST"])
def sync_handler():
    try:
        settings = db.get_settings()
        if not settings or not settings.get("api_key") or not settings.get("api_secret"):
            return jsonify({"success": False, "error": "API Key and Secret must be configured in settings first."}), 400
            
        key = settings["api_key"]
        secret = settings["api_secret"]
        url = settings["api_url"]
        
        # Sync mechanism
        if key.lower() in ["mock", "demo"]:
            synced_trades = delta_sync.get_mock_delta_trades()
        else:
            raw_fills = delta_sync.fetch_delta_fills(key, secret, url)
            synced_trades = delta_sync.match_fills_to_trades(raw_fills)
            
        # Merge with existing trades
        imported = 0
        existing_trades = {t["id"]: t for t in db.get_all_trades()}
        existing_refs = {t["external_ref_id"]: t for t in db.get_all_trades() if t["external_ref_id"]}
        
        for t in synced_trades:
            id_exists = t["id"] in existing_trades
            ref_exists = t.get("external_ref_id") and t["external_ref_id"] in existing_refs
            
            if not id_exists and not ref_exists:
                db.insert_or_update_trade(t)
                imported += 1
                
        return jsonify({
            "success": True, 
            "synced_count": len(synced_trades), 
            "imported_count": imported
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route("/api/db/clear", methods=["POST"])
def clear_db_handler():
    try:
        db.clear_all_trades()
        return jsonify({"success": True, "message": "All database records cleared."})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route("/api/db/import", methods=["POST"])
def import_db_handler():
    try:
        data = request.json
        if not data or "trades" not in data:
            return jsonify({"success": False, "error": "Invalid format"}), 400
            
        # Optional: Import settings
        settings_data = data.get("settings")
        if settings_data:
            db.save_settings(
                settings_data.get("apiKey", ""),
                settings_data.get("apiSecret", ""),
                settings_data.get("apiUrl", "https://api.india.delta.exchange"),
                settings_data.get("corsProxy", "")
            )
            
        # Import trades
        imported_count = 0
        existing_trades = {t["id"]: t for t in db.get_all_trades()}
        existing_refs = {t["external_ref_id"]: t for t in db.get_all_trades() if t["external_ref_id"]}
        
        for t in data["trades"]:
            id_exists = t.get("id") in existing_trades
            ref_exists = t.get("external_ref_id") and t["external_ref_id"] in existing_refs
            
            if not id_exists and not ref_exists:
                db.insert_or_update_trade(t)
                imported_count += 1
                
        return jsonify({"success": True, "imported": imported_count})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
