# DeltaJournal

A trading journal for Delta Exchange and any other market. Each person signs in to their own private journal.

- **Dashboard**: net P&L, win rate, equity curve, month calendar and recent trades
- **Trade journal**: search, filter, sort, add and edit trades, export to CSV
- **P&L calendar**: each day and week in green or red, with its trades
- **Analytics**: results by strategy, direction, asset, weekday, hour and market session
- **Strategies & risk**: results in R, stop losses, trades over your risk limit
- **Trade reviews**: a lesson for each trade, what mistakes cost, trades still to review
- **Delta Exchange** sync, **import & export** (CSV and JSON backup), a sample journal, light and dark design

Built with Flask, MySQL and plain JavaScript. There is no build step.

## Set up

You need Python 3.11 or newer and a MySQL 8 database.

1. Install the packages:

   ```
   pip install -r requirements.txt
   ```

2. Create a file named `.env` in this folder with your database details:

   ```
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=your_user
   DB_PASSWORD=your_password
   DB_NAME=trading_journal
   ```

3. Create the tables. This also adds two random keys to `.env`:

   ```
   python backend/manage.py setup
   ```

4. Start the site and open http://localhost:5000:

   ```
   python backend/app.py
   ```

Keep a private copy of `.env`. If `ENCRYPTION_KEY` is lost, everyone has to enter their Delta Exchange key again.

## Move trades over from the first version

The new version uses its own tables (their names start with `journal_`) and never changes the old `trades` and `settings` tables.

1. Do the set-up steps above with the same database.
2. Create your account on the site, and check that the time zone in Settings is right.
3. Copy the old trades and Delta Exchange key into that account:

   ```
   python backend/manage.py import-old you@example.com
   ```

It is safe to run this more than once. Trades that came from a Delta sync were saved in UTC, so they are moved to your time zone.
The old `settings` table still holds your API secret as plain text. Once you have checked the new site, delete the two old tables yourself.

## Commands

| Command | What it does |
| --- | --- |
| `python backend/manage.py setup` | Creates missing keys and tables |
| `python backend/manage.py import-old EMAIL` | Copies trades from the first version |
| `python backend/manage.py reset-password EMAIL` | Sets a new password for someone who forgot theirs |
| `python backend/manage.py sample-data EMAIL` | Adds sample trades (`--remove` takes them out) |

## Put it online

Run it behind HTTPS, with a real web server instead of `app.py`:

```
cd backend
python -m waitress --listen=127.0.0.1:8000 app:app
```

Then add these to `.env`:

| Setting | Meaning |
| --- | --- |
| `HTTPS_ONLY=on` | Only send the sign-in cookie over HTTPS. Turn this on for any public site. |
| `BEHIND_PROXY=on` | Trust the visitor address sent by one proxy, such as nginx or your host. Leave it off otherwise. |
| `ALLOW_SIGNUP=off` | Stop new accounts, for example once your group has signed up |
| `DB_SSL=off` | Turn off the encrypted database connection. Only for a server that can't use one. |

There is no "forgot password" email. Use `reset-password` instead.

## Tests

```
node --test tests/stats.test.mjs
```

The backend tests need `pip install pytest` and an empty local MySQL server. The top of `tests/test_backend.py` explains how to run them.
