"""Chat booking: the assistant offers real slots, holds seats, sends a payment link,
and confirms the booking only when the payment gateway reports the link as paid.

Flow (same for the web chat and WhatsApp):
  1. "book" starts a booking. The assistant asks for the group size and youngest age.
  2. It lists departures that can seat the whole group, read from live inventory.
  3. The traveller picks one. The seats are held for HOLD_MINUTES and the exact total is quoted.
  4. Only an explicit YES to that quote creates a payment link. Nothing is charged by the assistant:
     the traveller pays on the gateway's own page. Saved cards and mandates are never used.
  5. The gateway webhook (or the mock pay page in demo mode) settles the hold. The booking is created
     at that moment, after rechecking the departure. Expired holds free their seats automatically.

The server wires in its own inventory, catalogue, rule check and booking writer with configure().
"""
from datetime import date, datetime, timedelta, timezone
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import uuid

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    ZoneInfo = None

ACTIVE = ("held", "linking", "awaiting_payment")
STATE_IDLE_SECONDS = 3600
RAZORPAY_API = "https://api.razorpay.com/v1"

_hooks = {}


def configure(inventory, catalogue, check, record_booking, ticket):
    """inventory(db) -> slots with 'remaining'; catalogue(db) -> products;
    check(db, visitor, slot_id, guests, age, weights) -> (slot, product) or ValueError;
    record_booking(db, ref, visitor, slot, product, guests, age);
    ticket(db, visitor, product, question, context)."""
    _hooks.update(inventory=inventory, catalogue=catalogue, check=check,
                  record_booking=record_booking, ticket=ticket)


def initialize(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS booking_holds(
        id TEXT PRIMARY KEY, visitor TEXT NOT NULL, vendor TEXT NOT NULL DEFAULT '', product TEXT NOT NULL,
        slot TEXT NOT NULL, guests INTEGER NOT NULL, age INTEGER NOT NULL, weights TEXT NOT NULL DEFAULT '[]',
        unit_price INTEGER NOT NULL, total INTEGER NOT NULL, channel TEXT NOT NULL, recipient TEXT NOT NULL DEFAULT '',
        service_until INTEGER, status TEXT NOT NULL, created_at REAL NOT NULL, expires_at REAL NOT NULL,
        confirmed_at REAL, gateway TEXT NOT NULL DEFAULT '', link_id TEXT, link_url TEXT, pay_token TEXT,
        payment_id TEXT, paid_at REAL, booking TEXT, note TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS booking_holds_slot ON booking_holds(slot,status,expires_at);
    CREATE INDEX IF NOT EXISTS booking_holds_visitor ON booking_holds(visitor,status);
    CREATE TABLE IF NOT EXISTS payment_events(event_id TEXT PRIMARY KEY, received_at REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS chat_booking_state(
        visitor TEXT NOT NULL, vendor TEXT NOT NULL, product TEXT NOT NULL, step TEXT NOT NULL,
        guests INTEGER, age INTEGER, weights TEXT NOT NULL DEFAULT '[]', day TEXT,
        choices TEXT NOT NULL DEFAULT '[]', hold TEXT, updated_at REAL NOT NULL, PRIMARY KEY(visitor,vendor));
    """)


# ---------------------------------------------------------------- settings

def hold_minutes():
    try:
        minutes = float(os.environ.get("ENCORE_HOLD_MINUTES", "20"))
    except ValueError:
        minutes = 20
    minutes = min(max(minutes, 1), 120)
    # Razorpay refuses payment links that expire less than 15 minutes ahead.
    return max(minutes, 16) if gateway_name() == "razorpay" else minutes


def gateway_name():
    if all(os.environ.get(k) for k in ("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET")):
        return "razorpay"
    if os.environ.get("AIDEX_MODE", "demo") == "demo" or os.environ.get("ENCORE_MOCK_PAYMENTS") == "1":
        return "mock"
    return ""


def public_url():
    return os.environ.get("ENCORE_PUBLIC_URL", "http://127.0.0.1:8787").rstrip("/")


def _zone():
    name = os.environ.get("ENCORE_TIMEZONE", "Asia/Kolkata")
    try:
        return ZoneInfo(name) if ZoneInfo else timezone(timedelta(hours=5, minutes=30))
    except Exception:
        return timezone(timedelta(hours=5, minutes=30))


def clock(ts):
    return datetime.fromtimestamp(ts, _zone()).strftime("%-I:%M %p")


def rupees(amount):
    s = str(int(amount))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        head = re.sub(r"(\d)(?=(\d\d)+$)", r"\1,", head)
        s = head + "," + tail
    return "₹" + s


def pretty_day(day):
    try:
        return date.fromisoformat(day).strftime("%a %-d %b")
    except ValueError:
        return day


# ---------------------------------------------------------------- holds

def expire_holds(db, now=None):
    """Mark lapsed holds expired. Their seats already stopped counting at expires_at.
    Returns the expired rows so the caller can cancel gateway links and tell travellers."""
    now = time.time() if now is None else now
    rows = [dict(r) for r in db.execute(
        f"SELECT * FROM booking_holds WHERE status IN ({','.join('?'*len(ACTIVE))}) AND expires_at<=?", (*ACTIVE, now))]
    for r in rows:
        db.execute("UPDATE booking_holds SET status='expired' WHERE id=? AND status=?", (r["id"], r["status"]))
    return rows


def open_slots(db, product, guests, day=None, limit=6):
    slots = [s for s in _hooks["inventory"](db)
             if s["product"] == product and not s["cancelled"] and not s.get("paused")
             and s["remaining"] >= guests and (not day or s["day"] == day)]
    return slots[:limit]


def create_hold(db, visitor, vendor, slot_id, guests, age, weights, channel, recipient="", service_until=None, now=None):
    now = time.time() if now is None else now
    slot, product = _hooks["check"](db, visitor, slot_id, guests, age, weights)
    for old in db.execute(f"SELECT id FROM booking_holds WHERE visitor=? AND product=? AND status IN ({','.join('?'*len(ACTIVE))})",
                          (visitor, product["id"], *ACTIVE)).fetchall():
        db.execute("UPDATE booking_holds SET status='released',note='Replaced by a newer hold' WHERE id=?", (old["id"],))
    hold = {"id": "H" + uuid.uuid4().hex[:15], "visitor": visitor, "vendor": vendor, "product": product["id"],
            "slot": slot["id"], "guests": guests, "age": age, "weights": json.dumps(weights or []),
            "unit_price": int(product["price"]), "total": int(product["price"]) * guests, "channel": channel,
            "recipient": recipient, "service_until": service_until, "status": "held", "created_at": now,
            "expires_at": now + hold_minutes() * 60}
    db.execute(f"INSERT INTO booking_holds({','.join(hold)}) VALUES({','.join('?'*len(hold))})", tuple(hold.values()))
    return hold


def get_hold(db, hold_id, visitor=None):
    row = db.execute("SELECT * FROM booking_holds WHERE id=?" + (" AND visitor=?" if visitor else ""),
                     (hold_id, visitor) if visitor else (hold_id,)).fetchone()
    return dict(row) if row else None


def accept_quote(db, hold_id, visitor, quoted_total, now=None):
    """The traveller explicitly agreed to this slot and total. Reserve the right to create a link."""
    now = time.time() if now is None else now
    hold = get_hold(db, hold_id, visitor)
    if not hold or hold["status"] != "held" or hold["expires_at"] <= now:
        raise ValueError("That hold has ended. Say “book” to pick a departure again.")
    if not gateway_name():
        raise ValueError("Online payment is not set up for this business yet. The operator can confirm by message.")
    product = _hooks["catalogue"](db).get(hold["product"])
    if not product or int(product["price"]) * hold["guests"] != quoted_total or hold["total"] != quoted_total:
        raise ValueError("The price changed since the quote. Say “book” to see the current price.")
    db.execute("UPDATE booking_holds SET status='linking',confirmed_at=?,gateway=? WHERE id=? AND status='held'",
               (now, gateway_name(), hold_id))
    return hold


def issue_link(connect, hold_id, opener=None):
    """Create the gateway link outside any open transaction. Returns the URL or raises ValueError."""
    opener = opener or urlopen
    with connect() as db:
        hold = get_hold(db, hold_id)
    if not hold or hold["status"] != "linking":
        raise ValueError("That hold has ended. Say “book” to pick a departure again.")
    try:
        if hold["gateway"] == "razorpay":
            link_id, url = _razorpay_create(hold, connect, opener)
            token = None
        elif hold["gateway"] == "mock":
            token = secrets.token_urlsafe(18)
            link_id, url = "mock_" + hold["id"], f"{public_url()}/pay/{hold['id']}?t={token}"
        else:
            raise ValueError("Online payment is not set up for this business yet.")
    except ValueError:
        with connect() as db:
            db.execute("UPDATE booking_holds SET status='held',note='Payment link failed' WHERE id=? AND status='linking'", (hold_id,))
        raise
    with connect() as db:
        updated = db.execute("""UPDATE booking_holds SET status='awaiting_payment',link_id=?,link_url=?,pay_token=?
            WHERE id=? AND status='linking'""", (link_id, url, token, hold_id)).rowcount
    if not updated:
        cancel_link(dict(hold, link_id=link_id), opener)
        raise ValueError("That hold has ended. Say “book” to pick a departure again.")
    return url


def _razorpay_auth():
    pair = f"{os.environ['RAZORPAY_KEY_ID']}:{os.environ['RAZORPAY_KEY_SECRET']}".encode()
    return "Basic " + base64.b64encode(pair).decode()


def _razorpay_create(hold, connect, opener):
    with connect() as db:
        product = _hooks["catalogue"](db).get(hold["product"], {})
    slot_day, slot_time = hold["slot"].split("/")[1:3]
    body = {"amount": hold["total"] * 100, "currency": "INR", "accept_partial": False,
            "reference_id": hold["id"], "expire_by": int(hold["expires_at"]),
            "description": f"{product.get('name', hold['product'])} · {pretty_day(slot_day)} {slot_time} · {hold['guests']} guest(s)"[:2048],
            "notify": {"sms": False, "email": False}, "reminder_enable": False,
            "notes": {"hold": hold["id"], "slot": hold["slot"]}}
    if public_url().startswith("https://"):
        body.update(callback_url=public_url() + "/#trips", callback_method="get")
    req = Request(RAZORPAY_API + "/payment_links", data=json.dumps(body).encode(), method="POST",
                  headers={"Authorization": _razorpay_auth(), "Content-Type": "application/json"})
    try:
        with opener(req, timeout=20) as response:
            data = json.load(response)
        if data.get("reference_id") != hold["id"] or not str(data.get("short_url", "")).startswith("https://"):
            raise ValueError
        return data["id"], data["short_url"]
    except (HTTPError, OSError, ValueError, KeyError, TypeError):
        raise ValueError("The payment link could not be created. Your seats are still held, so reply YES to try again.")


def cancel_link(hold, opener=None):
    """Best effort: stop an unpaid Razorpay link from accepting money after its hold ended."""
    if hold.get("gateway") != "razorpay" or not hold.get("link_id") or gateway_name() != "razorpay":
        return
    opener = opener or urlopen
    req = Request(f"{RAZORPAY_API}/payment_links/{hold['link_id']}/cancel", data=b"{}", method="POST",
                  headers={"Authorization": _razorpay_auth(), "Content-Type": "application/json"})
    try:
        with opener(req, timeout=10):
            pass
    except (HTTPError, OSError):
        pass


def release(db, hold_id, visitor, reason="Released by traveller"):
    hold = get_hold(db, hold_id, visitor)
    if hold and hold["status"] in ACTIVE:
        db.execute("UPDATE booking_holds SET status='released',note=? WHERE id=?", (reason, hold_id))
        return dict(hold, status="released")
    return None


# ---------------------------------------------------------------- settlement

def verify_razorpay(body, signature):
    secret = os.environ.get("RAZORPAY_WEBHOOK_SECRET", "")
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), signature.encode())


def razorpay_event(db, payload, event_id, now=None):
    """Apply a verified Razorpay webhook. Returns the settled hold (for notifications) or None."""
    now = time.time() if now is None else now
    if event_id:
        if db.execute("SELECT 1 FROM payment_events WHERE event_id=?", (event_id,)).fetchone():
            return None
        db.execute("INSERT INTO payment_events VALUES(?,?)", (event_id, now))
    event = payload.get("event")
    link = payload.get("payload", {}).get("payment_link", {}).get("entity", {})
    hold = get_hold(db, str(link.get("reference_id", "")))
    if not hold or hold["gateway"] != "razorpay" or hold["link_id"] != link.get("id"):
        return None
    if event == "payment_link.paid":
        payment = payload.get("payload", {}).get("payment", {}).get("entity", {})
        if link.get("status") != "paid" or link.get("currency", "INR") != "INR":
            return None
        return settle(db, hold["id"], int(link.get("amount_paid", 0)), str(payment.get("id", "")), now)
    if event in ("payment_link.expired", "payment_link.cancelled") and hold["status"] in ACTIVE:
        db.execute("UPDATE booking_holds SET status='expired',note=? WHERE id=?", (event, hold["id"]))
    return None


def settle(db, hold_id, amount_paise, payment_id, now=None):
    """Money was received for this hold. Confirm the booking if the departure can still take the group."""
    now = time.time() if now is None else now
    hold = get_hold(db, hold_id)
    if not hold or hold["status"] in ("paid", "refund_due", "review"):
        return None
    if hold["status"] == "held":
        return None  # A link was never sent for an unconfirmed quote.
    product = _hooks["catalogue"](db).get(hold["product"], {"name": hold["product"]})
    if amount_paise != hold["total"] * 100:
        db.execute("UPDATE booking_holds SET status='review',payment_id=?,paid_at=?,note=? WHERE id=?",
                   (payment_id, now, f"Paid {amount_paise/100:.2f} against {hold['total']}", hold_id))
        _hooks["ticket"](db, hold["visitor"], hold["product"],
                         "Payment amount does not match the quoted total. Please reconcile.",
                         f"Hold {hold_id} · {hold['slot']} · {hold['guests']} guests · payment {payment_id}")
        return dict(hold, status="review", product_name=product["name"])
    # Stop counting the hold first, so the recheck sees only other travellers' seats.
    db.execute("UPDATE booking_holds SET status='paid',payment_id=?,paid_at=? WHERE id=?", (payment_id, now, hold_id))
    slot = next((s for s in _hooks["inventory"](db) if s["id"] == hold["slot"]), None)
    if slot and not slot["cancelled"] and slot["remaining"] >= hold["guests"]:
        ref = "B-" + hold_id[1:]
        _hooks["record_booking"](db, ref, hold["visitor"], slot, dict(product, price=hold["unit_price"]),
                                 hold["guests"], hold["age"])
        db.execute("UPDATE booking_holds SET booking=? WHERE id=?", (ref, hold_id))
        return dict(hold, status="paid", booking=ref, product_name=product["name"])
    db.execute("UPDATE booking_holds SET status='refund_due',note='Departure full or closed when payment arrived' WHERE id=?", (hold_id,))
    _hooks["ticket"](db, hold["visitor"], hold["product"],
                     "Payment received but the departure could no longer take this group. Refund or rebook the traveller.",
                     f"Hold {hold_id} · {hold['slot']} · {hold['guests']} guests · {rupees(hold['total'])} · payment {payment_id}")
    return dict(hold, status="refund_due", product_name=product["name"])


def settlement_message(hold):
    day, at = hold["slot"].split("/")[1:3]
    if hold["status"] == "paid":
        return (f"Payment received. Your booking {hold['booking']} is confirmed: {hold['product_name']}, "
                f"{pretty_day(day)} at {at}, {hold['guests']} guest(s), {rupees(hold['total'])} paid.")
    if hold["status"] == "refund_due":
        return ("Payment received, but that departure filled up or closed before it arrived. "
                "The operator has been alerted to refund or rebook you.")
    return "Payment received. The amount did not match the quote, so the operator will confirm your booking by message."


# ---------------------------------------------------------------- conversation

START = re.compile(r"\b(book|booking|reserve|reservation)\b|book\s*kar|\bbuk\b")
NOT_START = re.compile(r"\b(cancel|change|modify|reschedul\w*|refund|my bookings?|status|existing|already)\b")
YES = re.compile(r"^(yes|y|yes please|yep|haan|ha|han|ji|ji haan|ok|okay|confirm|confirmed|pay|send link|send the link|go ahead|done|theek hai)$")
NO = re.compile(r"^(no|n|nope|nahi|nahin|cancel|stop|release|cancel booking|don'?t book|not now)$")


def parse_party(text):
    t = text.lower()
    guests = age = None
    g = re.search(r"(\d{1,2})\s*(?:people|persons?|guests?|pax|log|adults?|members?|friends|of us|jan[ae]?|seats?|tickets?)\b", t) \
        or re.search(r"\b(?:for|we are|we're|group of|hum)\s*(\d{1,2})\b", t)
    if g:
        guests = int(g.group(1))
    a = re.search(r"(?:youngest|age[ds]?|umar|umr|aged)\D{0,15}(\d{1,3})", t) or re.search(r"(\d{1,3})\s*(?:years?|yrs?|y/?o|saal)\b", t)
    if a:
        age = int(a.group(1))
    if guests is None and age is None:
        nums = re.fullmatch(r"\s*(\d{1,2})\s*[,/& ]+\s*(\d{1,3})\s*", t)
        if nums:
            guests, age = int(nums.group(1)), int(nums.group(2))
    return guests, age


def parse_day(text, today=None):
    today = today or date.today()
    t = text.lower()
    if re.search(r"\b(day after tomorrow|parso)\b", t):
        return str(today + timedelta(days=2))
    if re.search(r"\b(tomorrow|kal)\b", t):
        return str(today + timedelta(days=1))
    m = re.search(r"\b(20\d\d-\d\d-\d\d)\b", t)
    if m:
        return m.group(1)
    for i, name in enumerate(("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")):
        if re.search(rf"\b{name}\b", t):
            return str(today + timedelta(days=(i - today.weekday()) % 7 or 7))
    return None


def _state(db, visitor, vendor, now):
    row = db.execute("SELECT * FROM chat_booking_state WHERE visitor=? AND vendor=?", (visitor, vendor)).fetchone()
    if row and row["updated_at"] + STATE_IDLE_SECONDS > now:
        return dict(row)
    if row:
        db.execute("DELETE FROM chat_booking_state WHERE visitor=? AND vendor=?", (visitor, vendor))
    return None


def _save(db, state, now):
    state = dict(state, updated_at=now)
    cols = ("visitor", "vendor", "product", "step", "guests", "age", "weights", "day", "choices", "hold", "updated_at")
    db.execute(f"INSERT OR REPLACE INTO chat_booking_state({','.join(cols)}) VALUES({','.join('?'*len(cols))})",
               tuple(state.get(c) for c in cols))


def _clear(db, visitor, vendor):
    db.execute("DELETE FROM chat_booking_state WHERE visitor=? AND vendor=?", (visitor, vendor))


def active(db, visitor, vendor, now=None):
    return _state(db, visitor, vendor, time.time() if now is None else now) is not None


def wants_booking(text):
    t = text.lower()
    return bool(START.search(t)) and not NOT_START.search(t)


def turn(db, visitor, vendor, product_id, text, channel, recipient="", service_until=None, now=None, today=None):
    """Advance the booking conversation. Returns None when the message is not part of a booking,
    otherwise {"reply": str, "issue_link": hold_id | None, "hold": hold_id | None}."""
    now = time.time() if now is None else now
    text = " ".join(text.split())
    query = text.lower().rstrip(".!?").strip()
    state = _state(db, visitor, vendor, now)
    if not state:
        if not product_id or not wants_booking(query):
            return None
        state = {"visitor": visitor, "vendor": vendor, "product": product_id, "step": "party",
                 "weights": "[]", "choices": "[]"}
    elif (product_id and wants_booking(query) and
          (product_id != state["product"] or (state["step"] == "payment" and
                                              (get_hold(db, state["hold"], visitor) or {}).get("status") not in ACTIVE))):
        # A new "book" starts afresh once the previous payment has settled or lapsed.
        state = {"visitor": visitor, "vendor": vendor, "product": product_id, "step": "party",
                 "weights": "[]", "choices": "[]"}
    products = _hooks["catalogue"](db)
    product = products.get(state["product"])
    if not product:
        _clear(db, visitor, vendor)
        return {"reply": "That experience is no longer listed. Pick another one to book.", "issue_link": None, "hold": None}
    done = lambda reply, **extra: dict({"reply": reply, "issue_link": None, "hold": state.get("hold")}, **extra)

    if NO.match(query):
        if state.get("hold"):
            release(db, state["hold"], visitor)
        _clear(db, visitor, vendor)
        return done("No problem. I released the seats and nothing was charged. Say “book” whenever you want to try again.", hold=None)

    if product.get("service_details") and not product["service_details"].get("legacy"):
        _clear(db, visitor, vendor)
        return done("This operator confirms variants and package terms personally, so I can't book it in chat yet. Ask your question and I'll pass it to them.")

    day = parse_day(query, today)
    if day:
        state["day"] = day
    guests, age = parse_party(query)
    if state["step"] in ("party", "slot") and (guests or age):
        if guests:
            state["guests"] = guests
        if age:
            state["age"] = age
        if state["step"] == "slot":
            state["step"] = "party"
            state["weights"] = "[]"

    if state["step"] == "payment":
        hold = get_hold(db, state["hold"], visitor)
        if not hold or hold["status"] not in ACTIVE:
            _clear(db, visitor, vendor)
            if hold and hold["status"] == "paid":
                return done(f"Your booking {hold['booking']} is confirmed. Say “book” to make another one.")
            return done("That payment window has closed and the seats were released. Say “book” to pick a departure again.")
        if YES.match(query) and hold["status"] == "held":
            state["step"] = "confirm"
        else:
            return done(f"Your payment link is ready{': ' + hold['link_url'] if hold.get('link_url') else ''}. "
                        f"The seats stay held until {clock(hold['expires_at'])}. Reply NO to release them.",
                        link=hold.get("link_url"))

    if state["step"] == "confirm":
        hold = get_hold(db, state["hold"], visitor)
        if not hold or hold["status"] != "held" or hold["expires_at"] <= now:
            state.update(step="party", hold=None)
            _save(db, state, now)
            return done("That hold ran out and the seats were released. Tell me the group size and youngest age to see fresh slots.")
        if YES.match(query):
            try:
                accept_quote(db, hold["id"], visitor, hold["total"], now)
            except ValueError as exc:
                return done(str(exc))
            state["step"] = "payment"
            _save(db, state, now)
            return done("Creating your secure payment link…", issue_link=hold["id"])
        slot_day, slot_time = hold["slot"].split("/")[1:3]
        return done(f"To book {product['name']} on {pretty_day(slot_day)} at {slot_time} for {hold['guests']} guest(s), "
                    f"reply YES to confirm {rupees(hold['total'])} and get the payment link, or NO to release the seats.")

    if state["step"] == "weights":
        weights = [float(w) for w in re.findall(r"\d{2,3}(?:\.\d)?", query)]
        if len(weights) != state["guests"]:
            return done(f"Please send {state['guests']} weight(s) in kg, one per guest, separated by commas (for example 62, 75).")
        low, high = product["weight_range"]
        if any(not low <= w <= high for w in weights):
            return done(f"Every guest must weigh between {low} and {high} kg for this experience. Check the weights, or reply NO to stop.")
        state["weights"] = json.dumps(weights)
        state["step"] = "party"

    if state["step"] == "slot":
        choices = json.loads(state["choices"])
        pick = re.fullmatch(r"(?:slot|option|no\.?|number|#)?\s*(\d{1,2})", query)
        chosen = choices[int(pick.group(1)) - 1] if pick and 1 <= int(pick.group(1)) <= len(choices) else \
            next((c for c in choices if c.split("/")[2] in query or c.split("/")[2].lstrip("0") in query), None)
        if not chosen:
            return done(f"Reply with a slot number from 1 to {len(choices)}, or NO to stop.")
        try:
            hold = create_hold(db, visitor, vendor, chosen, state["guests"], state["age"],
                               json.loads(state["weights"]) or None, channel, recipient, service_until, now)
        except ValueError as exc:
            state["step"] = "party"
            _save(db, state, now)
            return done(f"{exc} Here are the latest options:\n" + (_offer(db, state, product, now) or ""))
        state.update(step="confirm", hold=hold["id"])
        _save(db, state, now)
        slot_day, slot_time = chosen.split("/")[1:3]
        return done(f"I'm holding {hold['guests']} seat(s) on {product['name']}, {pretty_day(slot_day)} at {slot_time}, "
                    f"until {clock(hold['expires_at'])}.\nTotal: {rupees(hold['total'])} ({hold['guests']} × {rupees(hold['unit_price'])}).\n"
                    "Reply YES to confirm this slot and price and I'll send a secure payment link. Reply NO to release the seats.",
                    hold=hold["id"])

    # step == party: collect what is still missing, then offer slots
    if not state.get("guests") or not state.get("age"):
        _save(db, state, now)
        need = "How many guests, and how old is the youngest?" if not state.get("guests") and not state.get("age") else \
            "How many guests are coming?" if not state.get("guests") else "How old is the youngest guest?"
        return done(f"Let's book {product['name']} ({rupees(product['price'])} per guest). {need} For example: 3 people, youngest 21.")
    if not 1 <= state["guests"] <= 30:
        state["guests"] = None
        _save(db, state, now)
        return done("I can book 1 to 30 guests in chat. How many guests are coming?")
    if state["age"] < product.get("age", 0):
        _clear(db, visitor, vendor)
        return done(f"Sorry, the minimum age for {product['name']} is {product['age']}, so I can't book this group. "
                    "Ask me for an experience that suits younger guests.")
    if "weight_range" in product and len(json.loads(state["weights"])) != state["guests"]:
        state["step"] = "weights"
        _save(db, state, now)
        low, high = product["weight_range"]
        return done(f"This experience allows {low}–{high} kg per guest. Send each guest's weight in kg, separated by commas.")
    offer = _offer(db, state, product, now)
    if not offer:
        _save(db, state, now)
        when = f" on {pretty_day(state['day'])}" if state.get("day") else ""
        return done(f"No departure{when} has {state['guests']} free seats right now. Try another day or a smaller group, or reply NO to stop.")
    return done(offer)


def _offer(db, state, product, now):
    slots = open_slots(db, product["id"], state["guests"], state.get("day"))
    if not slots and state.get("day"):
        state["day"] = None
        slots = open_slots(db, product["id"], state["guests"])
    if not slots:
        return ""
    state.update(step="slot", choices=json.dumps([s["id"] for s in slots]))
    _save(db, state, now)
    total = rupees(product["price"] * state["guests"])
    lines = [f"{i}. {pretty_day(s['day'])} at {s['time']} · {s['remaining']} seats left" for i, s in enumerate(slots, 1)]
    return (f"Open departures for {state['guests']} guest(s) on {product['name']} ({total} total):\n" + "\n".join(lines) +
            "\nReply with the slot number to hold it.")


def status(db, hold_id, visitor):
    hold = get_hold(db, hold_id, visitor)
    if not hold:
        return {"status": "unknown"}
    out = {k: hold[k] for k in ("id", "status", "slot", "guests", "total", "expires_at", "booking")}
    if hold["status"] in ACTIVE and hold["expires_at"] <= time.time():
        out["status"] = "expired"
    if hold["status"] in ("paid", "refund_due", "review"):
        name = _hooks["catalogue"](db).get(hold["product"], {}).get("name", hold["product"])
        out["message"] = settlement_message(dict(hold, product_name=name))
    return out
