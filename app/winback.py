"""WhatsApp win-back flow for travellers who leave a chatbot conversation unhappy.

A traveller who has opted in to WhatsApp offers and then has an unsatisfying chat
(a thumbs-down, a low rating or clearly negative wording) gets at most three
template messages over about a week. Each message carries a single-use coupon with
a percentage, a rupee cap, a minimum order value and a 48-hour expiry, plus a
tracked link that opens the storefront with the coupon ready to apply.

The sequence stops as soon as the traveller clicks a link, books, or replies STOP.
Discounts come off the listed price shown on the bill. Prices are never raised to
offset a discount.

All rules are deterministic and configurable with environment variables.
"""
from datetime import datetime, timedelta
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo
import json
import os
import re
import secrets
import time

HOUR = 3600
DAY = 86400


def _num(key, default):
    value = os.environ.get(key, "")
    return float(value) if value.strip() else default


def _ints(key, default):
    value = os.environ.get(key, "")
    return [float(v) for v in value.split(",")] if value.strip() else default


def settings():
    """Read the current guardrails. Called per use so tests and operators can change env vars."""
    percents = _ints("WINBACK_PERCENTS", [10, 15, 20])
    ceiling = _num("WINBACK_MAX_PERCENT", 20)
    if any(p <= 0 for p in percents):
        raise ValueError("WINBACK_PERCENTS must be positive.")
    steps = list(zip(
        _ints("WINBACK_DELAYS_HOURS", [1, 72, 144]),
        [min(p, ceiling) for p in percents],
        _ints("WINBACK_CAPS_INR", [100, 150, 200]),
        _ints("WINBACK_MIN_ORDER_INR", [799, 999, 1299]),
    ))
    if not steps:
        raise ValueError("Configure at least one win-back step.")
    quiet = os.environ.get("WINBACK_QUIET_HOURS", "21-9").strip()
    return dict(
        steps=[dict(delay=d * HOUR, percent=int(p), cap=int(c), min_order=int(m)) for d, p, c, m in steps],
        code_ttl=_num("WINBACK_CODE_TTL_HOURS", 48) * HOUR,
        cooldown=_num("WINBACK_COOLDOWN_DAYS", 30) * DAY,
        signal_window=_num("WINBACK_SIGNAL_WINDOW_HOURS", 24) * HOUR,
        quiet=tuple(int(x) for x in quiet.split("-")) if quiet else None,
        tz=ZoneInfo(os.environ.get("WINBACK_TIMEZONE", "Asia/Kolkata")),
        base_url=os.environ.get("WINBACK_PUBLIC_URL", "http://127.0.0.1:8787").rstrip("/"),
    )


def initialize(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS wb_optins(visitor TEXT PRIMARY KEY, recipient TEXT NOT NULL DEFAULT '',
        opted_in_at REAL, opted_out_at REAL);
    CREATE INDEX IF NOT EXISTS wb_optins_recipient ON wb_optins(recipient);
    CREATE TABLE IF NOT EXISTS wb_signals(id INTEGER PRIMARY KEY, visitor TEXT NOT NULL, vendor TEXT, product TEXT,
        reason TEXT NOT NULL, at REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS wb_sequences(id TEXT PRIMARY KEY, visitor TEXT NOT NULL, vendor TEXT, product TEXT,
        reason TEXT NOT NULL, started_at REAL NOT NULL, status TEXT NOT NULL DEFAULT 'active', stopped_at REAL, stop_reason TEXT);
    CREATE INDEX IF NOT EXISTS wb_sequences_visitor ON wb_sequences(visitor, started_at);
    CREATE TABLE IF NOT EXISTS wb_messages(id TEXT PRIMARY KEY, sequence TEXT NOT NULL, step INTEGER NOT NULL,
        send_at REAL NOT NULL, status TEXT NOT NULL DEFAULT 'scheduled', coupon TEXT, token TEXT UNIQUE,
        sent_at REAL, clicked_at REAL, provider_id TEXT, UNIQUE(sequence, step));
    CREATE TABLE IF NOT EXISTS wb_coupons(code TEXT PRIMARY KEY, visitor TEXT NOT NULL, sequence TEXT NOT NULL,
        percent INTEGER NOT NULL, cap_inr INTEGER NOT NULL, min_order_inr INTEGER NOT NULL, product TEXT,
        expires_at REAL NOT NULL, status TEXT NOT NULL DEFAULT 'issued', booking TEXT, discount_inr INTEGER);
    """)
    columns = {r[1] for r in db.execute("PRAGMA table_info(bookings)")}
    if columns and "discount" not in columns:
        db.execute("ALTER TABLE bookings ADD COLUMN discount INTEGER NOT NULL DEFAULT 0")
    if columns and "coupon" not in columns:
        db.execute("ALTER TABLE bookings ADD COLUMN coupon TEXT")


# ---------------------------------------------------------------- unhappy detection

NEGATIVE = re.compile(
    r"\b(useless|not (?:helpful|useful|working)|unhelpful|waste of time|worst|terrible|bad bot|stupid|"
    r"annoying|frustrat\w*|(?:doesn'?t|don'?t|didn'?t) (?:understand|help)|wrong answer|"
    r"bakwas|bekaa?r|faltu|kuch nahi samajh|samajh nahi|kya bakwas)\b", re.I)


def unhappy_reason(text="", rating=None, helpful=None):
    """Return why a chat counts as unsatisfying, or None. Explicit feedback wins over wording."""
    if helpful is False:
        return "thumbs-down"
    if helpful is True:
        return None
    if isinstance(rating, int) and not isinstance(rating, bool) and 1 <= rating <= 5:
        return f"rated {rating}/5" if rating <= 2 else None
    if isinstance(text, str) and NEGATIVE.search(text):
        return "negative wording"
    return None


# ---------------------------------------------------------------- opt-in and enrolment

def opt_in(db, visitor, recipient, now=None):
    """Record explicit consent. recipient is a verified WhatsApp number ('' in demo preview mode)."""
    now = now or time.time()
    db.execute("""INSERT INTO wb_optins(visitor,recipient,opted_in_at,opted_out_at) VALUES(?,?,?,NULL)
        ON CONFLICT(visitor) DO UPDATE SET recipient=excluded.recipient, opted_in_at=excluded.opted_in_at, opted_out_at=NULL""",
               (visitor, recipient, now))
    recent = db.execute("SELECT * FROM wb_signals WHERE visitor=? AND at>=? ORDER BY at DESC LIMIT 1",
                        (visitor, now - settings()["signal_window"])).fetchone()
    return start(db, visitor, recent["vendor"], recent["product"], recent["reason"], now) if recent else None


def opt_out(db, visitor=None, recipient=None, now=None, reason="opted out"):
    now = now or time.time()
    if recipient:
        visitors = [r[0] for r in db.execute("SELECT visitor FROM wb_optins WHERE recipient=?", (recipient,))]
    else:
        visitors = [visitor]
    for v in visitors:
        db.execute("UPDATE wb_optins SET opted_out_at=? WHERE visitor=?", (now, v))
        stop(db, v, "opted_out", reason, now)
    return len(visitors)


def is_opted_in(db, visitor):
    row = db.execute("SELECT opted_out_at, opted_in_at FROM wb_optins WHERE visitor=?", (visitor,)).fetchone()
    return bool(row and row["opted_in_at"] and not row["opted_out_at"])


def record_signal(db, visitor, vendor="", product="", text="", rating=None, helpful=None, now=None):
    """Log an unsatisfying chat and start a sequence if the traveller is eligible."""
    reason = unhappy_reason(text, rating, helpful)
    if not reason:
        return None
    now = now or time.time()
    db.execute("INSERT INTO wb_signals(visitor,vendor,product,reason,at) VALUES(?,?,?,?,?)",
               (visitor, vendor or "", product or "", reason, now))
    return start(db, visitor, vendor, product, reason, now)


def start(db, visitor, vendor, product, reason, now=None):
    """Schedule the sequence. Returns the sequence id, or None when a guardrail blocks it."""
    now = now or time.time()
    cfg = settings()
    if not is_opted_in(db, visitor):
        return None
    last = db.execute("SELECT started_at FROM wb_sequences WHERE visitor=? ORDER BY started_at DESC LIMIT 1",
                      (visitor,)).fetchone()
    if last and last["started_at"] > now - cfg["cooldown"]:
        return None  # one win-back per cooldown window, active or not
    seq = "wb-" + secrets.token_hex(8)
    db.execute("INSERT INTO wb_sequences(id,visitor,vendor,product,reason,started_at) VALUES(?,?,?,?,?,?)",
               (seq, visitor, vendor or "", product or "", reason, now))
    for i, step in enumerate(cfg["steps"]):
        db.execute("INSERT INTO wb_messages(id,sequence,step,send_at) VALUES(?,?,?,?)",
                   (f"{seq}-{i + 1}", seq, i + 1, now + step["delay"]))
    return seq


def stop(db, visitor, status, reason, now=None):
    now = now or time.time()
    for row in db.execute("SELECT id FROM wb_sequences WHERE visitor=? AND status='active'", (visitor,)).fetchall():
        db.execute("UPDATE wb_sequences SET status=?,stopped_at=?,stop_reason=? WHERE id=?", (status, now, reason, row["id"]))
        db.execute("UPDATE wb_messages SET status='cancelled' WHERE sequence=? AND status='scheduled'", (row["id"],))


# ---------------------------------------------------------------- sending

def next_allowed(at, cfg):
    """Move a send time out of quiet hours (local time) to the next morning."""
    if not cfg["quiet"]:
        return at
    start_h, end_h = cfg["quiet"]
    local = datetime.fromtimestamp(at, cfg["tz"])
    h = local.hour
    quiet = (h >= start_h or h < end_h) if start_h > end_h else (start_h <= h < end_h)
    if not quiet:
        return at
    morning = local.replace(hour=end_h, minute=0, second=0, microsecond=0)
    if h >= end_h:
        morning += timedelta(days=1)
    return morning.timestamp()


def claim_due(db, now=None):
    """Inside one transaction: issue coupons for due messages and mark them 'sending'.

    Returns the jobs to send. Network calls happen after the transaction commits.
    """
    now = now or time.time()
    cfg = settings()
    jobs = []
    rows = db.execute("""SELECT m.*, s.visitor, s.vendor, s.product, o.recipient FROM wb_messages m
        JOIN wb_sequences s ON s.id=m.sequence JOIN wb_optins o ON o.visitor=s.visitor
        WHERE m.status='scheduled' AND m.send_at<=? AND s.status='active' AND o.opted_out_at IS NULL
        ORDER BY m.send_at LIMIT 50""", (now,)).fetchall()
    for m in rows:
        allowed = next_allowed(now, cfg)
        if allowed > now:
            db.execute("UPDATE wb_messages SET send_at=? WHERE id=?", (allowed, m["id"]))
            continue
        step = cfg["steps"][min(m["step"], len(cfg["steps"])) - 1]
        code = "ENC" + secrets.token_hex(3).upper()
        token = secrets.token_urlsafe(12)
        db.execute("""INSERT INTO wb_coupons(code,visitor,sequence,percent,cap_inr,min_order_inr,product,expires_at)
            VALUES(?,?,?,?,?,?,?,?)""", (code, m["visitor"], m["sequence"], step["percent"], step["cap"],
                                          step["min_order"], m["product"], now + cfg["code_ttl"]))
        db.execute("UPDATE wb_messages SET status='sending', coupon=?, token=? WHERE id=?", (code, token, m["id"]))
        jobs.append(dict(id=m["id"], step=m["step"], visitor=m["visitor"], vendor=m["vendor"], recipient=m["recipient"],
                         code=code, percent=step["percent"], cap=step["cap"], min_order=step["min_order"],
                         hours=int(cfg["code_ttl"] // HOUR), link=f"{cfg['base_url']}/r/{token}"))
    return jobs


def message_text(job):
    """Plain text used for the demo preview. Live sends use the approved template with the same values."""
    return (f"We're sorry our chat didn't help. Here's {job['percent']}% off your next Encore adventure "
            f"(up to ₹{job['cap']} off on bookings of ₹{job['min_order']} or more). "
            f"Code {job['code']}, valid for {job['hours']} hours, one use: {job['link']}  Reply STOP to opt out.")


def template_request(job):
    """Build a WhatsApp Cloud API template message. Returns None when live sending is not configured."""
    name = os.environ.get(f"WINBACK_TEMPLATE_STEP{job['step']}")
    token = os.environ.get("WHATSAPP_ACCESS_TOKEN")
    sender = os.environ.get("WHATSAPP_PHONE_NUMBER_ID", "")
    version = os.environ.get("WHATSAPP_GRAPH_VERSION", "")
    if not (job["recipient"] and name and token and sender.isdecimal() and re.fullmatch(r"v\d+\.\d+", version)):
        return None
    params = [str(job["percent"]), str(job["cap"]), str(job["min_order"]), job["code"], str(job["hours"]), job["link"]]
    body = {"messaging_product": "whatsapp", "biz_opaque_callback_data": job["id"], "to": job["recipient"],
            "type": "template", "template": {"name": name,
                                             "language": {"code": os.environ.get("WHATSAPP_TEMPLATE_LANGUAGE", "en_US")},
                                             "components": [{"type": "body", "parameters": [{"type": "text", "text": p} for p in params]}]}}
    return Request(f"https://graph.facebook.com/{version}/{sender}/messages", data=json.dumps(body).encode(),
                   headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})


def deliver(job, opener=urlopen):
    """Send one job. Returns (status, provider_id)."""
    req = template_request(job)
    if req is None:
        return "previewed", None
    try:
        with opener(req, timeout=20) as response:
            return "sent", json.load(response)["messages"][0]["id"]
    except HTTPError as exc:
        return ("rejected" if 400 <= exc.code < 500 else "failed"), None
    except (OSError, ValueError, KeyError, IndexError, TypeError):
        return "failed", None


def record_delivery(db, job, status, provider_id=None, now=None):
    now = now or time.time()
    db.execute("UPDATE wb_messages SET status=?, provider_id=?, sent_at=? WHERE id=? AND status='sending'",
               (status, provider_id, now, job["id"]))
    if status == "previewed":
        # Demo mode: show the message as a simulated WhatsApp notification on the storefront.
        db.execute("INSERT OR IGNORE INTO reply_outbox(ticket,vendor,visitor,channel,reply) VALUES(?,?,?,?,?)",
                   ("winback-" + job["id"], job["vendor"], job["visitor"], "WhatsApp", message_text(job)))
    if status in ("rejected", "failed"):
        db.execute("UPDATE wb_coupons SET status='void' WHERE code=?", (job["code"],))
    seq = job["id"].rsplit("-", 1)[0]
    if not db.execute("SELECT 1 FROM wb_messages WHERE sequence=? AND status IN ('scheduled','sending')", (seq,)).fetchone():
        db.execute("UPDATE wb_sequences SET status='completed', stopped_at=?, stop_reason='all messages sent' "
                   "WHERE id=? AND status='active'", (now, seq))


def run_due(connect, now=None, opener=urlopen):
    """Claim, send and record every due message. connect() returns a sqlite3 connection."""
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        jobs = claim_due(db, now)
    db.close()
    for job in jobs:
        status, provider_id = deliver(job, opener)
        with connect() as db:
            record_delivery(db, job, status, provider_id, now)
        db.close()
    return len(jobs)


# ---------------------------------------------------------------- clicks, replies, redemptions

def click(db, token, now=None):
    """Record a tracked-link click, stop the sequence and return the coupon to apply."""
    now = now or time.time()
    row = db.execute("""SELECT m.id, m.coupon, s.visitor, s.product FROM wb_messages m JOIN wb_sequences s ON s.id=m.sequence
        WHERE m.token=?""", (token,)).fetchone()
    if not row:
        return None
    db.execute("UPDATE wb_messages SET clicked_at=COALESCE(clicked_at,?) WHERE id=?", (now, row["id"]))
    stop(db, row["visitor"], "clicked", "tracked link opened", now)
    return dict(code=row["coupon"], product=row["product"])


STOP_WORDS = re.compile(r"^\s*(stop|unsubscribe|opt ?out|cancel|band karo|mat bhejo)\s*[.!]*\s*$", re.I)


def inbound_text(db, recipient, text, now=None):
    """Handle a WhatsApp reply. Returns True when it was an opt-out keyword."""
    if isinstance(text, str) and STOP_WORDS.match(text):
        return opt_out(db, recipient=recipient, now=now, reason="replied STOP") > 0
    return False


def coupon_details(db, visitor, code, now=None):
    now = now or time.time()
    row = db.execute("SELECT * FROM wb_coupons WHERE code=? AND visitor=?", (str(code).strip().upper(), visitor)).fetchone()
    if not row:
        raise ValueError("This coupon is not linked to your account.")
    if row["status"] != "issued":
        raise ValueError("This coupon has already been used.")
    if row["expires_at"] <= now:
        raise ValueError("This coupon has expired.")
    return dict(code=row["code"], percent=row["percent"], cap_inr=row["cap_inr"],
                min_order_inr=row["min_order_inr"], expires_at=row["expires_at"])


def discount_for(coupon, total):
    """Rupee discount for a booking total. Never more than the cap, never below zero."""
    if total < coupon["min_order_inr"]:
        raise ValueError(f"This coupon needs a booking of ₹{coupon['min_order_inr']} or more.")
    return max(0, min(coupon["cap_inr"], total * coupon["percent"] // 100))


def redeem(db, visitor, code, booking, total, now=None):
    """Apply a coupon to a booking inside the booking transaction. Returns the rupee discount."""
    now = now or time.time()
    coupon = coupon_details(db, visitor, code, now)
    discount = discount_for(coupon, total)
    used = db.execute("UPDATE wb_coupons SET status='redeemed', booking=?, discount_inr=? WHERE code=? AND status='issued'",
                      (booking, discount, coupon["code"]))
    if not used.rowcount:
        raise ValueError("This coupon has already been used.")
    seq = db.execute("SELECT sequence FROM wb_coupons WHERE code=?", (coupon["code"],)).fetchone()["sequence"]
    db.execute("UPDATE wb_coupons SET status='void' WHERE sequence=? AND status='issued'", (seq,))
    return discount, coupon["code"]


def booked(db, visitor, now=None):
    """Any confirmed booking ends an active sequence."""
    stop(db, visitor, "converted", "booked", now)


def overview(db, limit=50):
    """Operator view: sequences with their messages and coupon outcomes."""
    seqs = [dict(r) for r in db.execute("SELECT * FROM wb_sequences ORDER BY started_at DESC LIMIT ?", (limit,))]
    for s in seqs:
        s["messages"] = [dict(r) for r in db.execute(
            "SELECT m.step,m.status,m.send_at,m.sent_at,m.clicked_at,m.coupon,c.percent,c.cap_inr,c.min_order_inr,c.status AS coupon_status,"
            "c.discount_inr FROM wb_messages m LEFT JOIN wb_coupons c ON c.code=m.coupon WHERE m.sequence=? ORDER BY m.step", (s["id"],))]
    counts = {r[0]: r[1] for r in db.execute("SELECT status, COUNT(*) FROM wb_sequences GROUP BY status")}
    discount = db.execute("SELECT COALESCE(SUM(discount_inr),0) FROM wb_coupons WHERE status='redeemed'").fetchone()[0]
    return dict(sequences=seqs, counts=counts, discount_given_inr=discount)
