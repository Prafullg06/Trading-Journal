"""Needs an empty local MySQL server that the tests may write to:

    TEST_DB_PORT=3307 TEST_DB_USER=root TEST_DB_PASSWORD=... python -m pytest tests

It only ever connects to 127.0.0.1 and works in its own journal_test database
(or TEST_DB_NAME, which lets two halves run side by side).
"""
import os
import sys
import uuid
from datetime import datetime
from pathlib import Path

import pytest
from cryptography.fernet import Fernet

if not os.environ.get("TEST_DB_PORT"):
    pytest.skip("Set TEST_DB_PORT to run the backend tests", allow_module_level=True)

NAME = os.environ.get("TEST_DB_NAME", "journal_test")
os.environ.update(
    JOURNAL_ENV_FILE=os.devnull,  # Never read the real .env
    DB_HOST="127.0.0.1", DB_PORT=os.environ["TEST_DB_PORT"], DB_USER=os.environ.get("TEST_DB_USER", "root"),
    DB_PASSWORD=os.environ["TEST_DB_PASSWORD"], DB_NAME=NAME,
    SECRET_KEY="test", ENCRYPTION_KEY=Fernet.generate_key().decode(),
)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

import app as journal  # noqa: E402
import db  # noqa: E402
import delta_sync  # noqa: E402
import manage  # noqa: E402

OWN = {"X-Requested-With": "journal"}
TRADE = {
    "asset": "btcusd", "direction": "long", "entry_time": "2026-12-01T10:00", "exit_time": "2026-12-01T12:00",
    "entry_price": 100, "exit_price": 110, "size": 2, "fees": 1, "stop_loss": 95, "target_price": 120,
}


@pytest.fixture(scope="session", autouse=True)
def database():
    db.create_schema()
    db.create_schema()  # Running setup again must be harmless


class Person:
    def __init__(self, tz="Asia/Kolkata"):
        self.http = journal.app.test_client()
        self.email = f"{uuid.uuid4().hex}@example.com"
        created = self.call("post", "/api/auth/register", 201, name="Test", email=self.email, password="correct horse", timezone=tz)
        assert created["user"]["timezone"] == tz

    def call(self, method, path, status=200, **data):
        response = self.http.open(path, method=method.upper(), json=data if method != "get" else None, headers=OWN)
        assert response.status_code == status, response.get_data(as_text=True)
        return response.get_json()

    @property
    def trades(self):
        return self.call("get", "/api/journal")["trades"]


@pytest.fixture
def ana():
    return Person()


@pytest.fixture
def ben():
    return Person()


def test_needs_sign_in():
    visitor = journal.app.test_client()
    for method, path in [("GET", "/api/journal"), ("GET", "/api/export"), ("POST", "/api/trades"), ("POST", "/api/sync"),
                         ("DELETE", "/api/trades"), ("PUT", "/api/delta"), ("PUT", "/api/settings")]:
        assert visitor.open(path, method=method, json={}, headers=OWN).status_code == 401, path


def test_other_websites_cannot_act_for_a_user(ana):
    assert ana.http.post("/api/trades", json=TRADE).status_code == 403
    assert ana.trades == []


def test_trade_is_saved_with_calculated_profit(ana):
    ana.call("post", "/api/trades", 201, **TRADE)
    (trade,) = ana.trades
    assert (trade["asset"], trade["direction"], trade["realized_pnl"], trade["source"]) == ("BTCUSD", "LONG", 19, "manual")
    assert trade["entry_time"] == "2026-12-01 10:00:00"
    assert trade["session"] == "Asia"  # 10:00 in India is 04:30 UTC


def test_people_cannot_touch_each_others_data(ana, ben):
    trade_id = ana.call("post", "/api/trades", 201, **TRADE)["id"]
    strategy = ana.call("post", "/api/strategies", name="Secret", rules="mine")["id"]
    assert ben.trades == []
    assert ben.call("get", "/api/export")["trades"] == []
    ben.call("put", f"/api/trades/{trade_id}", 404, **TRADE)
    ben.call("delete", f"/api/trades/{trade_id}", 404)
    ben.call("put", f"/api/strategies/{strategy}", 400, name="Taken")
    ben.call("delete", f"/api/strategies/{strategy}")
    ben.call("post", "/api/trades", 400, **TRADE, strategy_id=strategy)
    ben.call("post", "/api/import/trades", trades=[{**TRADE, "id": trade_id, "asset": "OVERWRITE"}])
    ben.call("delete", "/api/trades")
    mine = ana.call("get", "/api/journal")
    assert [t["asset"] for t in mine["trades"]] == ["BTCUSD"]
    assert [s["name"] for s in mine["strategies"]] == ["Secret"]


@pytest.mark.parametrize("change, message", [
    ({"stop_loss": 105}, "below the entry"),
    ({"target_price": 90}, "above the entry"),
    ({"direction": "short"}, "above the entry"),
    ({"exit_time": "2026-11-30T12:00"}, "before entry"),
    ({"size": "nan"}, "normal number"),
    ({"size": 0}, "more than zero"),
    ({"entry_time": "yesterday"}, "not a date"),
    ({"asset": " "}, "missing"),
])
def test_wrong_trades_are_explained(ana, change, message):
    assert message in ana.call("post", "/api/trades", 400, **{**TRADE, **change})["error"]


def test_a_typed_strategy_is_reused_or_created(ana):
    first = ana.call("post", "/api/trades", 201, **TRADE, strategy="Breakout", review="Wait for the close")["id"]
    ana.call("post", "/api/trades", 201, **TRADE, strategy="breakout")
    ana.call("put", f"/api/trades/{first}", **TRADE, strategy="Café", review="Smaller size")
    ana.call("post", "/api/trades", 201, **TRADE, strategy="Cafe")  # MySQL treats this as the same name
    ana.call("post", "/api/trades", 400, **{**TRADE, "size": 0}, strategy="Never saved")
    mine = ana.call("get", "/api/journal")
    names = {s["id"]: s["name"] for s in mine["strategies"]}
    assert sorted(names.values()) == ["Breakout", "Café"]
    assert sorted(names[t["strategy_id"]] for t in mine["trades"]) == ["Breakout", "Café", "Café"]
    assert next(t for t in mine["trades"] if t["id"] == first)["review"] == "Smaller size"


def test_deleting_a_strategy_keeps_its_trades(ana):
    strategy = ana.call("post", "/api/strategies", name="Breakout")["id"]
    ana.call("post", "/api/strategies", 409, name="breakout")
    ana.call("post", "/api/trades", 201, **TRADE, strategy_id=strategy)
    ana.call("delete", f"/api/strategies/{strategy}")
    assert [t["strategy_id"] for t in ana.trades] == [None]


def test_a_key_delta_refuses_is_not_saved(ana, monkeypatch):
    class Answer:
        status_code = 401
        json = staticmethod(lambda: {"success": False, "error": {"code": "invalid_api_key"}})
    monkeypatch.setattr(delta_sync.requests, "get", lambda *_, **__: Answer)
    answer = ana.call("put", "/api/delta", 502, key="my-delta-key-1234", secret="s", url=delta_sync.API_URLS[0])
    assert "invalid_api_key" in answer["error"]
    assert not ana.call("get", "/api/journal")["user"]["delta"]["connected"]


def test_all_pages_of_fills_are_read(monkeypatch):
    pages = {None: ([1, 2], "x"), "x": ([3], "y"), "y": ([], None)}
    monkeypatch.setattr(delta_sync, "fetch_page", lambda _key, _secret, _url, after=None: pages[after])
    assert delta_sync.fetch_delta_fills("k", "s", delta_sync.API_URLS[0]) == [1, 2, 3]


def test_api_secret_is_encrypted_and_never_returned(ana, monkeypatch):
    monkeypatch.setattr(delta_sync, "fetch_page", lambda *_: ([], None))
    answer = ana.call("put", "/api/delta", key="my-delta-key-1234", secret="top-secret-value", url=delta_sync.API_URLS[0])
    assert answer["user"]["delta"]["connected"] and answer["user"]["delta"]["key_ending"] == "1234"
    everything = str(answer) + str(ana.call("get", "/api/journal")) + str(ana.call("get", "/api/export"))
    assert "top-secret-value" not in everything and "my-delta-key" not in everything
    conn = db.connect()
    stored = db.user_by_email(conn, ana.email)
    conn.close()
    assert "top-secret-value" not in stored["delta_secret"] and "my-delta-key" not in stored["delta_key"]
    ana.call("put", "/api/delta", 400, key="k", secret="s", url="http://169.254.169.254")
    assert not ana.call("delete", "/api/delta")["user"]["delta"]["connected"]


def api_fill(number, side, price, size, at, fee="0.5"):
    return {"id": number, "product_symbol": "BTCUSD", "side": side, "price": str(price), "size": size, "commission": fee,
            "created_at": at, "product": {"contract_value": "0.001"}}


def test_sync_pairs_fills_and_is_repeatable(ana, monkeypatch):
    fills = [  # Newest first, as the exchange sends them
        api_fill(4, "sell", 120, 1000, "2026-12-01T20:30:00.900000Z"),
        api_fill(3, "sell", 110, 1000, "2026-12-01T20:30:00.500000Z"),
        api_fill(2, "buy", 100, 500, "2026-12-01T10:00:01.000000Z"),
        api_fill(1, "buy", 100, 1000, "2026-12-01T10:00:00.000000Z"),
    ]
    monkeypatch.setattr(delta_sync, "fetch_page", lambda *_: (fills, None))
    ana.call("post", "/api/sync", 400)
    ana.call("put", "/api/delta", key="my-delta-key-1234", secret="secret", url=delta_sync.API_URLS[0])
    assert ana.call("post", "/api/sync") == {"found": 2, "imported": 2}
    assert ana.call("post", "/api/sync") == {"found": 2, "imported": 0}
    first, second = sorted(ana.trades, key=lambda t: t["exit_price"])
    assert (first["size"], first["realized_pnl"]) == (1, 9)           # 10 gross, 1 fees
    assert (second["size"], second["realized_pnl"]) == (0.5, 9.25)    # 10 gross, 0.5 + 0.25 fees
    assert first["exit_time"] == "2026-12-02 02:00:00"                # 20:30 UTC is the next day in India
    assert first["source"] == "delta"


def test_fills_file_matches_what_was_synced(ana):
    fills = [
        {"symbol": "btcusd", "side": "sell", "price": "110", "size": "1", "fee": "0.5", "id": "2", "time": "2026-12-01 12:00:00.123456+05:30 IST"},
        {"symbol": "btcusd", "side": "buy", "price": "100", "size": "1", "fee": "0.5", "id": "1", "time": "2026-12-01 10:00:00.123456+05:30 IST"},
        {"symbol": "btcusd", "side": "buy", "price": "x", "size": "1", "id": "9", "time": "2026-12-01 10:00:00"},
    ]
    answer = ana.call("post", "/api/import/fills", fills=fills)
    assert (answer["imported"], answer["problem_count"], answer["problems"][0]["row"]) == (1, 1, 3)
    assert ana.call("post", "/api/import/fills", fills=fills)["already_there"] == 1
    assert (ana.trades[0]["entry_time"], ana.trades[0]["realized_pnl"]) == ("2026-12-01 10:00:00", 9)


def test_csv_import_twice_adds_nothing(ana):
    row = {k: str(v) for k, v in TRADE.items()} | {"strategy": "Breakout"}
    answer = ana.call("post", "/api/import/trades", trades=[row, row, {"asset": "X"}])
    assert (answer["imported"], answer["problem_count"]) == (2, 1)
    assert ana.call("post", "/api/import/trades", trades=[row, row])["imported"] == 0
    assert [s["name"] for s in ana.call("get", "/api/journal")["strategies"]] == ["Breakout"]


def test_backup_restores_into_another_account(ana, ben):
    strategy = ana.call("post", "/api/strategies", name="Breakout", rules="Wait for the close")["id"]
    ana.call("post", "/api/trades", 201, **TRADE, strategy_id=strategy, review="Take it again")
    backup = ana.call("get", "/api/export")
    assert ben.call("post", "/api/import/trades", **backup)["imported"] == 1
    again = ben.call("get", "/api/export")
    assert again == backup
    assert ana.call("post", "/api/import/trades", **backup)["imported"] == 0


def test_wrong_passwords_are_limited(ana):
    for _ in range(8):
        ana.call("post", "/api/auth/login", 401, email=ana.email, password="wrong")
    ana.call("post", "/api/auth/login", 429, email=ana.email, password="correct horse")


def test_new_password_signs_out_other_devices(ana):
    phone = Person.__new__(Person)
    phone.http = journal.app.test_client()
    phone.call("post", "/api/auth/login", email=ana.email.upper(), password="correct horse")
    ana.call("put", "/api/auth/password", 400, current="wrong", new="another password")
    ana.call("put", "/api/auth/password", current="correct horse", new="another password")
    ana.call("get", "/api/journal")
    phone.call("get", "/api/journal", 401)


def test_deleting_an_account_removes_its_trades(ana):
    ana.call("post", "/api/trades", 201, **TRADE)
    ana.call("delete", "/api/auth/account", 400, password="wrong")
    ana.call("delete", "/api/auth/account", password="correct horse")
    ana.call("get", "/api/journal", 401)
    ana.call("post", "/api/auth/login", 401, email=ana.email, password="correct horse")


def test_old_trades_are_copied_and_old_tables_kept(ana, capsys):
    conn = db.connect()
    db.run(conn, "DROP TABLE IF EXISTS trades")
    db.run(conn, "DROP TABLE IF EXISTS settings")
    db.run(conn, """CREATE TABLE trades (id VARCHAR(50) PRIMARY KEY, asset VARCHAR(50) NOT NULL, direction VARCHAR(10) NOT NULL,
        entry_time DATETIME NOT NULL, exit_time DATETIME, entry_price DECIMAL(20, 8) NOT NULL, exit_price DECIMAL(20, 8),
        size DECIMAL(20, 8) NOT NULL, realized_pnl DECIMAL(20, 8), fees DECIMAL(20, 8) DEFAULT 0.0,
        mistakes VARCHAR(255) DEFAULT '', notes TEXT, external_ref_id VARCHAR(255) UNIQUE,
        strategy VARCHAR(80) DEFAULT '', review TEXT)""")
    db.run(conn, "CREATE TABLE settings (id INT PRIMARY KEY, api_key VARCHAR(255), api_secret VARCHAR(255), api_url VARCHAR(255))")
    db.run(conn, "INSERT INTO settings VALUES (1, 'old-delta-key-9876', 'old-secret', %s)", (delta_sync.API_URLS[0],))
    insert = "INSERT INTO trades VALUES (%s, 'BTCUSD', 'LONG', '2026-06-04 20:00:00', '2026-06-04 21:00:00', 100, 110, 1, 9, 1, '', %s, %s, %s, 'Be patient')"
    db.run(conn, insert, ("dt_1", "Synced from Delta Exchange (Fills: 11 -> 12)", "delta_11_12_1.0", "Breakout"))
    db.run(conn, insert, ("mt_1", "My own", None, None))
    conn.commit()
    conn.close()

    args = type("Args", (), {"email": ana.email})
    manage.import_old(args)
    manage.import_old(args)
    assert "Copied 0 of 2" in capsys.readouterr().out
    entry = {t["id"]: t["entry_time"] for t in ana.trades}
    assert entry == {"dt_1": "2026-06-05 01:30:00", "mt_1": "2026-06-04 20:00:00"}  # Only the synced one was in UTC
    mine = ana.call("get", "/api/journal")
    assert mine["user"]["delta"]["key_ending"] == "9876"
    assert [s["name"] for s in mine["strategies"]] == ["Breakout"]
    assert {t["review"] for t in mine["trades"]} == {"Be patient"}

    conn = db.connect()
    old = db.rows(conn, "SELECT id, entry_time FROM trades ORDER BY id")
    conn.close()
    assert old == [{"id": "dt_1", "entry_time": datetime(2026, 6, 4, 20)}, {"id": "mt_1", "entry_time": datetime(2026, 6, 4, 20)}]
