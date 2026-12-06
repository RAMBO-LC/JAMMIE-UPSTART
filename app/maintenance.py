"""Maintenance and vacancy: when equipment goes down, shrink capacity and rehome the travellers it displaces.

Example: a rafting operator runs 4 rafts of 8 seats, so each round seats 32. One raft breaks on Saturday.
The operator reports "1 of 4 rafts down, Saturday all day". Every Saturday round drops to 24 seats.

  1. Capacity. Each departure inside the outage window keeps (units - units down) / units of its seats.
     Overlapping outages add up. When the equipment is back, the seats return.
  2. Overbooking. Unpaid seat holds on a now-overfull departure are released first. Then the most recent
     bookings are bumped until the departure fits again. Groups are never split.
  3. Suggested plan, in order of least disruption for each bumped group:
       delay        a later departure the same day that still has room
       extra_round  an extra round the operator said they can run that day
       next_day     the first departure on a following day with room. That day's room already counts its
                    own outage and every group carried over from earlier days.
       refund       nothing fits within the horizon
     Same-day options are allocated for every affected group before any next-day seats are given out,
     so a Sunday traveller is not pushed out of a Sunday round by a carried-over Saturday group.
  4. The operator reviews the plan, may change any group's choice, and approves it. Nothing moves, and no
     traveller is told anything, before approval. Approval rechecks every seat count in one transaction.
  5. On approval, bookings move, extra rounds open, refunds go to Razorpay when the traveller paid there,
     and each traveller gets a WhatsApp update (and an update in My trips).

The server supplies inventory, catalogue, ownership and ticket hooks with configure().
"""
from datetime import date, datetime, timedelta
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import json
import os
import re
import time
import uuid

import chat_booking

CHOICES = ("delay", "extra_round", "next_day", "refund")
LABELS = {"delay": "Later round, same day", "extra_round": "Extra round, same day",
          "next_day": "Next available day", "refund": "Cancel and refund"}
ACTIVE_HOLDS = chat_booking.ACTIVE
_hooks = {}


def configure(inventory, catalogue, owner, business_name, ticket):
    """inventory(db) -> slots with 'remaining'; catalogue(db) -> products; owner(product, db) -> vendor;
    business_name(db, vendor) -> str; ticket(db, visitor, product, question, context)."""
    _hooks.update(inventory=inventory, catalogue=catalogue, owner=owner, business_name=business_name, ticket=ticket)


def initialize(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS mt_fleet(product TEXT PRIMARY KEY, units INTEGER NOT NULL, unit_label TEXT NOT NULL DEFAULT 'unit');
    CREATE TABLE IF NOT EXISTS mt_outages(
        id TEXT PRIMARY KEY, vendor TEXT NOT NULL, product TEXT NOT NULL, units_down INTEGER NOT NULL,
        starts TEXT NOT NULL, ends TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', extra_times TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'active', created_at REAL NOT NULL, ended_at REAL);
    CREATE TABLE IF NOT EXISTS mt_slot_changes(
        outage TEXT NOT NULL, slot TEXT NOT NULL, base_capacity INTEGER NOT NULL, new_capacity INTEGER NOT NULL,
        PRIMARY KEY(outage, slot));
    CREATE TABLE IF NOT EXISTS mt_plans(
        id TEXT PRIMARY KEY, outage TEXT NOT NULL, vendor TEXT NOT NULL, product TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft', created_at REAL NOT NULL, decided_at REAL);
    CREATE TABLE IF NOT EXISTS mt_items(
        id TEXT PRIMARY KEY, plan TEXT NOT NULL, booking TEXT NOT NULL, visitor TEXT NOT NULL, guests INTEGER NOT NULL,
        from_slot TEXT NOT NULL, choice TEXT NOT NULL, to_slot TEXT, suggested TEXT NOT NULL, position INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS mt_extra_rounds(
        plan TEXT NOT NULL, slot TEXT NOT NULL, capacity INTEGER NOT NULL, PRIMARY KEY(plan, slot));
    CREATE TABLE IF NOT EXISTS mt_refunds(
        id TEXT PRIMARY KEY, booking TEXT NOT NULL UNIQUE, plan TEXT NOT NULL, visitor TEXT NOT NULL, product TEXT NOT NULL, amount INTEGER NOT NULL,
        gateway TEXT NOT NULL, payment_id TEXT, status TEXT NOT NULL, provider_id TEXT, note TEXT NOT NULL DEFAULT '',
        created_at REAL NOT NULL, updated_at REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS mt_notices(
        id TEXT PRIMARY KEY, plan TEXT NOT NULL, booking TEXT NOT NULL, visitor TEXT NOT NULL, product TEXT NOT NULL, recipient TEXT NOT NULL DEFAULT '',
        business TEXT NOT NULL, text TEXT NOT NULL, service_until INTEGER, status TEXT NOT NULL, provider_id TEXT,
        created_at REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS booking_contacts(booking TEXT PRIMARY KEY, recipient TEXT NOT NULL);
    """)


# ---------------------------------------------------------------- helpers

def _stamp(slot):
    return f"{slot['day']} {slot['time']}"


def _fleet(db, product):
    row = db.execute("SELECT * FROM mt_fleet WHERE product=?", (product,)).fetchone()
    return dict(row) if row else None


def _slots(db, product):
    return [s for s in _hooks["inventory"](db) if s["product"] == product]


def _active_outages(db, product):
    return [dict(r) for r in db.execute(
        "SELECT * FROM mt_outages WHERE product=? AND status='active' ORDER BY created_at", (product,))]


def _covers(outage, slot):
    return outage["starts"] <= _stamp(slot) < outage["ends"]


def _parse_stamp(day, at, field):
    try:
        date.fromisoformat(day)
    except (TypeError, ValueError):
        raise ValueError(f"Choose a valid {field} date.")
    if not isinstance(at, str) or not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", at):
        raise ValueError(f"Choose a valid {field} time.")
    return f"{day} {at}"


def _base_capacity(db, slot_id, current):
    """The slot's capacity before any active outage touched it."""
    row = db.execute("""SELECT c.base_capacity FROM mt_slot_changes c JOIN mt_outages o ON o.id=c.outage
        WHERE c.slot=? AND o.status='active' ORDER BY o.created_at LIMIT 1""", (slot_id,)).fetchone()
    return row["base_capacity"] if row else current


def reduced(base, units, down):
    """Seats left on a departure when `down` of `units` are out of service. 32 seats, 1 of 4 down -> 24."""
    return max(0, base * max(units - down, 0) // units) if units else base


def apply_capacity(db, product, restore=None):
    """Set every future departure of the product to the capacity the active outages allow.
    `restore` maps slot -> (base, capacity we set) for an outage that just ended: those departures go back
    to base unless the operator has edited them since. Returns {slot_id: (old, new)} for changed slots."""
    restore = restore or {}
    fleet = _fleet(db, product)
    outages = _active_outages(db, product)
    changed = {}
    for slot in _slots(db, product):
        if slot["cancelled"]:
            continue
        covering = [o for o in outages if _covers(o, slot)]
        base = _base_capacity(db, slot["id"], slot["capacity"])
        if covering and fleet:
            down = sum(o["units_down"] for o in covering)
            target = reduced(base, fleet["units"], down)
            for o in covering:
                db.execute("INSERT OR IGNORE INTO mt_slot_changes VALUES(?,?,?,?)", (o["id"], slot["id"], base, target))
                db.execute("UPDATE mt_slot_changes SET new_capacity=? WHERE outage=? AND slot=?", (target, o["id"], slot["id"]))
        elif slot["id"] in restore and restore[slot["id"]][1] == slot["capacity"]:
            target = restore[slot["id"]][0]
        else:
            target = slot["capacity"]
        if target != slot["capacity"]:
            db.execute("UPDATE slots SET capacity=? WHERE id=?", (target, slot["id"]))
            changed[slot["id"]] = (slot["capacity"], target)
    return changed


def apply_all(db):
    """Run after new departures are created so they also carry any active outage."""
    for row in db.execute("SELECT DISTINCT product FROM mt_outages WHERE status='active'").fetchall():
        apply_capacity(db, row["product"])


# ---------------------------------------------------------------- overbooking and the plan

def _bookings(db, slot_id):
    return [dict(r) for r in db.execute(
        "SELECT rowid AS seq,* FROM bookings WHERE slot=? AND status='Confirmed' ORDER BY rowid", (slot_id,))]


def release_overflow_holds(db, product, now=None):
    """Unpaid holds give way first on a departure that no longer fits everyone. Returns the released holds."""
    now = time.time() if now is None else now
    released = []
    for slot in _slots(db, product):
        if slot["cancelled"] or slot["remaining"] >= 0:
            continue
        for hold in db.execute(f"""SELECT * FROM booking_holds WHERE slot=? AND expires_at>? AND status IN
                ({','.join('?' * len(ACTIVE_HOLDS))}) ORDER BY created_at DESC""", (slot["id"], now, *ACTIVE_HOLDS)).fetchall():
            db.execute("UPDATE booking_holds SET status='released',note='Seats withdrawn: equipment out of service' WHERE id=?",
                       (hold["id"],))
            released.append(dict(hold))
            slot["remaining"] += hold["guests"]
            if slot["remaining"] >= 0:
                break
    return released


def _bump(bookings, overflow):
    """Choose whole groups to move so at least `overflow` seats free up. Latest bookings move first;
    any group that turns out not to be needed stays put."""
    bumped, freed = [], 0
    for b in reversed(bookings):
        if freed >= overflow:
            break
        bumped.append(b)
        freed += b["guests"]
    for b in sorted(bumped, key=lambda b: b["guests"]):
        if freed - b["guests"] >= overflow:
            bumped.remove(b)
            freed -= b["guests"]
    return sorted(bumped, key=lambda b: b["seq"])


def build_plan(db, outage_id, now=None):
    """Draft a reallocation plan for every booking the outage displaces. Nothing is changed for travellers."""
    now = time.time() if now is None else now
    outage = db.execute("SELECT * FROM mt_outages WHERE id=?", (outage_id,)).fetchone()
    if not outage:
        raise ValueError("Choose a reported outage.")
    product = outage["product"]
    for old in db.execute("SELECT id FROM mt_plans WHERE product=? AND status='draft'", (product,)).fetchall():
        db.execute("UPDATE mt_plans SET status='replaced',decided_at=? WHERE id=?", (now, old["id"]))
    plan = "P" + uuid.uuid4().hex[:15]
    db.execute("INSERT INTO mt_plans(id,outage,vendor,product,created_at) VALUES(?,?,?,?,?)",
               (plan, outage_id, outage["vendor"], product, now))
    slots = [s for s in _slots(db, product) if not s["cancelled"]]
    _propose_extra_rounds(db, plan, product, slots)
    items = []
    for slot in slots:
        if slot["remaining"] < 0:
            for b in _bump(_bookings(db, slot["id"]), -slot["remaining"]):
                items.append({"booking": b["id"], "visitor": b["visitor"], "guests": b["guests"], "from_slot": slot["id"]})
    ledger = _ledger(db, plan, [])
    for item in items:
        ledger[item["from_slot"]]["remaining"] += item["guests"]
    # Pass 1: keep groups on their own day where possible.
    for item in items:
        pick = next(iter(_candidates(ledger, item, ("delay", "extra_round"))), None)
        if pick:
            _assign(ledger, item, pick)
    # Pass 2: carry the rest forward, earliest day first.
    horizon = _horizon_days()
    for item in items:
        if "choice" not in item:
            pick = next(iter(_candidates(ledger, item, ("next_day",), horizon)), None)
            if pick:
                _assign(ledger, item, pick)
            else:
                item.update(choice="refund", to_slot=None)
    for position, item in enumerate(items):
        db.execute("""INSERT INTO mt_items(id,plan,booking,visitor,guests,from_slot,choice,to_slot,suggested,position)
            VALUES(?,?,?,?,?,?,?,?,?,?)""", ("I" + uuid.uuid4().hex[:15], plan, item["booking"], item["visitor"], item["guests"],
                                             item["from_slot"], item["choice"], item["to_slot"], item["choice"], position))
    return plan


def _horizon_days():
    try:
        return min(max(int(os.environ.get("MAINTENANCE_HORIZON_DAYS", "3")), 1), 14)
    except ValueError:
        return 3


def _propose_extra_rounds(db, plan, product, slots):
    """For each day an outage covers, offer the extra round times the operator said are possible.
    An extra round seats what a regular round seats with the remaining equipment."""
    taken = {s["id"] for s in slots}
    for outage in _active_outages(db, product):
        times = json.loads(outage["extra_times"])
        days = sorted({s["day"] for s in slots if _covers(outage, s)})
        for day in days:
            regular = [s["capacity"] for s in slots if s["day"] == day]
            for at in times:
                sid = f"{product}/{day}/{at}"
                if sid in taken or not regular:
                    continue
                taken.add(sid)
                db.execute("INSERT OR IGNORE INTO mt_extra_rounds VALUES(?,?,?)", (plan, sid, max(regular)))


def _ledger(db, plan, items, skip=None):
    """Seats left per departure if the plan were applied: live inventory, plus proposed extra rounds,
    plus seats freed by groups leaving, minus seats taken by groups arriving."""
    product = db.execute("SELECT product FROM mt_plans WHERE id=?", (plan,)).fetchone()["product"]
    ledger = {s["id"]: {"id": s["id"], "day": s["day"], "time": s["time"], "remaining": s["remaining"],
                        "capacity": s["capacity"], "extra": False, "open": not s["cancelled"] and not s.get("paused")}
              for s in _slots(db, product)}
    for r in db.execute("SELECT * FROM mt_extra_rounds WHERE plan=?", (plan,)):
        _, day, at = r["slot"].split("/")
        ledger.setdefault(r["slot"], {"id": r["slot"], "day": day, "time": at, "remaining": r["capacity"],
                                      "capacity": r["capacity"], "extra": True, "open": True})
    for item in items:
        if item["id"] == skip:
            continue
        ledger[item["from_slot"]]["remaining"] += item["guests"]
        if item["to_slot"] in ledger:
            ledger[item["to_slot"]]["remaining"] -= item["guests"]
    return ledger


def _candidates(ledger, item, kinds, horizon=None):
    origin = ledger[item["from_slot"]]
    horizon = _horizon_days() if horizon is None else horizon
    last_day = str(date.fromisoformat(origin["day"]) + timedelta(days=horizon))
    out = []
    for s in sorted(ledger.values(), key=lambda s: (s["day"], s["time"])):
        if s["id"] == item["from_slot"] or not s["open"] or s["remaining"] < item["guests"]:
            continue
        if s["day"] == origin["day"] and s["time"] > origin["time"]:
            kind = "extra_round" if s["extra"] else "delay"
        elif origin["day"] < s["day"] <= last_day:
            kind = "next_day"
        else:
            continue
        if kind in kinds:
            out.append({"choice": kind, "slot": s["id"], "day": s["day"], "time": s["time"], "seats": s["remaining"],
                        "extra": s["extra"]})
    order = {k: i for i, k in enumerate(kinds)}
    return sorted(out, key=lambda c: (order[c["choice"]], c["day"], c["time"]))


def _assign(ledger, item, pick):
    item.update(choice=pick["choice"], to_slot=pick["slot"])
    ledger[pick["slot"]]["remaining"] -= item["guests"]


def _items(db, plan):
    return [dict(r) for r in db.execute("SELECT * FROM mt_items WHERE plan=? ORDER BY position", (plan,))]


def _problems(db, plan, items):
    """Departures that would still be overfull if the plan were applied."""
    ledger = _ledger(db, plan, items)
    touched = {i["from_slot"] for i in items} | {i["to_slot"] for i in items if i["to_slot"]}
    product = db.execute("SELECT product FROM mt_plans WHERE id=?", (plan,)).fetchone()["product"]
    touched |= {s["id"] for s in _slots(db, product) if s["remaining"] < 0 and not s["cancelled"]}
    return [ledger[s] for s in sorted(touched) if s in ledger and ledger[s]["remaining"] < 0]


def choose(db, vendor, item_id, choice, to_slot=None):
    item = db.execute("""SELECT i.* FROM mt_items i JOIN mt_plans p ON p.id=i.plan
        WHERE i.id=? AND p.vendor=? AND p.status='draft'""", (item_id, vendor)).fetchone()
    if not item:
        raise ValueError("This plan has already been approved or replaced. Refresh to see the latest plan.")
    if choice not in CHOICES:
        raise ValueError("Choose how to rehome this group.")
    item = dict(item)
    if choice == "refund":
        to_slot = None
    else:
        ledger = _ledger(db, item["plan"], _items(db, item["plan"]), skip=item_id)
        fits = {c["slot"]: c for c in _candidates(ledger, item, (choice,))}
        if to_slot not in fits:
            raise ValueError("That departure no longer has room for this group. Pick another option.")
    db.execute("UPDATE mt_items SET choice=?,to_slot=? WHERE id=?", (choice, to_slot, item_id))


# ---------------------------------------------------------------- operator actions

def set_fleet(db, vendor, product, units, unit_label):
    _own(db, vendor, product)
    if type(units) is not int or not 1 <= units <= 500:
        raise ValueError("Enter how many units (for example rafts) you run, from 1 to 500.")
    label = (unit_label or "unit").strip()[:20] or "unit"
    if _active_outages(db, product):
        raise ValueError("Mark the current outage as fixed before changing the fleet size.")
    db.execute("INSERT OR REPLACE INTO mt_fleet VALUES(?,?,?)", (product, units, label))


def report_outage(db, vendor, product, units_down, start_day, start_time, end_day, end_time, reason="",
                  extra_times=(), now=None):
    """Mark equipment out of service. Shrinks capacity right away and drafts a plan for displaced groups."""
    now = time.time() if now is None else now
    _own(db, vendor, product)
    fleet = _fleet(db, product)
    if not fleet:
        raise ValueError("Set how many units this experience runs before reporting one out of service.")
    starts = _parse_stamp(start_day, start_time, "start")
    ends = _parse_stamp(end_day, end_time, "end")
    if ends <= starts:
        raise ValueError("The end must be after the start.")
    already = sum(o["units_down"] for o in _active_outages(db, product) if o["starts"] < ends and starts < o["ends"])
    if type(units_down) is not int or not 1 <= units_down <= fleet["units"] - already:
        raise ValueError(f"Enter how many {fleet['unit_label']}s are out of service, from 1 to {fleet['units'] - already}.")
    if not isinstance(extra_times, (list, tuple)) or len(extra_times) > 6 or any(
            not isinstance(t, str) or not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", t) for t in extra_times):
        raise ValueError("Enter extra round times as HH:MM, up to six.")
    outage = "O" + uuid.uuid4().hex[:15]
    db.execute("""INSERT INTO mt_outages(id,vendor,product,units_down,starts,ends,reason,extra_times,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)""", (outage, vendor, product, units_down, starts, ends, str(reason or "")[:200],
                                       json.dumps(sorted(set(extra_times))), now))
    changed = apply_capacity(db, product)
    released = release_overflow_holds(db, product, now)
    plan = build_plan(db, outage, now)
    return {"outage": outage, "plan": plan, "changed": changed, "released_holds": released}


def end_outage(db, vendor, outage_id, now=None):
    """The equipment is back. Seats return to departures it no longer covers. Moved groups stay moved."""
    now = time.time() if now is None else now
    row = db.execute("SELECT * FROM mt_outages WHERE id=? AND vendor=? AND status='active'", (outage_id, vendor)).fetchone()
    if not row:
        raise ValueError("This outage has already ended.")
    restore = {c["slot"]: (c["base_capacity"], c["new_capacity"])
               for c in db.execute("SELECT * FROM mt_slot_changes WHERE outage=?", (outage_id,))}
    db.execute("UPDATE mt_outages SET status='ended',ended_at=? WHERE id=?", (now, outage_id))
    db.execute("UPDATE mt_plans SET status='discarded',decided_at=? WHERE outage=? AND status='draft'", (now, outage_id))
    return apply_capacity(db, row["product"], restore)


def discard(db, vendor, plan):
    if not db.execute("UPDATE mt_plans SET status='discarded',decided_at=? WHERE id=? AND vendor=? AND status='draft'",
                      (time.time(), plan, vendor)).rowcount:
        raise ValueError("This plan has already been approved or replaced.")


def replan(db, vendor, outage_id, now=None):
    row = db.execute("SELECT * FROM mt_outages WHERE id=? AND vendor=? AND status='active'", (outage_id, vendor)).fetchone()
    if not row:
        raise ValueError("This outage has already ended.")
    return build_plan(db, outage_id, now)


def approve(db, vendor, plan, now=None):
    """Apply the plan in the caller's transaction. Returns refund ids to send to the gateway after commit."""
    now = time.time() if now is None else now
    row = db.execute("SELECT * FROM mt_plans WHERE id=? AND vendor=? AND status='draft'", (plan, vendor)).fetchone()
    if not row:
        raise ValueError("This plan has already been approved or replaced. Refresh to see the latest plan.")
    items = _items(db, plan)
    for item in items:
        live = db.execute("SELECT * FROM bookings WHERE id=?", (item["booking"],)).fetchone()
        if not live or live["status"] != "Confirmed" or live["slot"] != item["from_slot"] or live["guests"] != item["guests"]:
            raise ValueError("A booking in this plan changed since it was drafted. Rebuild the plan and review it again.")
    problems = _problems(db, plan, items)
    if problems:
        p = problems[0]
        raise ValueError(f"The {p['time']} departure on {chat_booking.pretty_day(p['day'])} would still be over capacity "
                         f"by {-p['remaining']} seat(s). Change a choice or rebuild the plan.")
    product_id = row["product"]
    product = _hooks["catalogue"](db).get(product_id, {"name": product_id})
    business = _hooks["business_name"](db, vendor)
    fleet = _fleet(db, product_id) or {"unit_label": "unit"}
    used = {i["to_slot"] for i in items if i["to_slot"]}
    for extra in db.execute("SELECT * FROM mt_extra_rounds WHERE plan=?", (plan,)).fetchall():
        if extra["slot"] in used:
            _, day, at = extra["slot"].split("/")
            if db.execute("SELECT 1 FROM slots WHERE id=?", (extra["slot"],)).fetchone():
                raise ValueError(f"A departure at {at} on {chat_booking.pretty_day(day)} already exists. Rebuild the plan.")
            db.execute("INSERT INTO slots(id,product,day,time,capacity) VALUES(?,?,?,?,?)",
                       (extra["slot"], product_id, day, at, extra["capacity"]))
    refunds = []
    for item in items:
        booking = dict(db.execute("SELECT * FROM bookings WHERE id=?", (item["booking"],)).fetchone())
        if item["choice"] == "refund":
            db.execute("UPDATE bookings SET status='Cancelled by operator' WHERE id=?", (booking["id"],))
            refund = _queue_refund(db, plan, booking, product_id, now)
            refunds.append(refund["id"])
            text = notice_text(item, product["name"], business, fleet["unit_label"], refund)
        else:
            db.execute("UPDATE bookings SET slot=? WHERE id=?", (item["to_slot"], booking["id"]))
            text = notice_text(item, product["name"], business, fleet["unit_label"])
        _queue_notice(db, plan, booking, product_id, business, text, now)
    db.execute("UPDATE mt_plans SET status='approved',decided_at=? WHERE id=?", (now, plan))
    return refunds


# ---------------------------------------------------------------- messages

def notice_text(item, product_name, business, unit_label, refund=None):
    _, day, at = item["from_slot"].split("/")
    head = (f"Update from {business}: one of our {unit_label}s is out of service, so we can't run your "
            f"{product_name} at {at} on {chat_booking.pretty_day(day)} as planned.")
    if item["choice"] == "refund":
        if refund["gateway"] == "razorpay":
            how = (f"{chat_booking.rupees(refund['amount'])} is being refunded to the payment method you used. "
                   "Bank refunds usually arrive in 5 to 7 working days.")
        elif refund["gateway"] == "mock":
            how = f"{chat_booking.rupees(refund['amount'])} is refunded (demo payment, no money moved)."
        else:
            how = f"The operator will refund {chat_booking.rupees(refund['amount'])} to you directly."
        return f"{head} Booking {item['booking']} is cancelled. {how} Sorry for the change."
    _, new_day, new_at = item["to_slot"].split("/")
    if item["choice"] == "next_day":
        when = f"We've moved your group of {item['guests']} to {chat_booking.pretty_day(new_day)} at {new_at}."
    elif item["choice"] == "extra_round":
        when = f"We've added an extra round for your group of {item['guests']} at {new_at} the same day."
    else:
        when = f"Your group of {item['guests']} now goes at {new_at} the same day."
    return (f"{head} {when} Booking {item['booking']} stays the same and there's nothing extra to pay. "
            "Reply here if the new time doesn't work and we'll sort it out or refund you.")


def _contact(db, booking_id):
    """The WhatsApp number this traveller gave for this booking, and how long free-form replies are allowed."""
    hold = db.execute("""SELECT recipient,service_until FROM booking_holds WHERE booking=? AND channel='WhatsApp'
        AND recipient!=''""", (booking_id,)).fetchone()
    if hold:
        return hold["recipient"], hold["service_until"]
    row = db.execute("SELECT recipient FROM booking_contacts WHERE booking=?", (booking_id,)).fetchone()
    return (row["recipient"], None) if row else ("", None)


def _queue_notice(db, plan, booking, product, business, text, now):
    recipient, service_until = _contact(db, booking["id"])
    status = "queued" if recipient else "no_contact"
    db.execute("""INSERT INTO mt_notices(id,plan,booking,visitor,product,recipient,business,text,service_until,status,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)""", ("N" + uuid.uuid4().hex[:15], plan, booking["id"], booking["visitor"], product, recipient,
                                         business, text, service_until, status, now))
    # Also show it in the traveller's My trips updates.
    ticket = str(uuid.uuid4())
    db.execute("""INSERT INTO tickets(id,visitor,product,question,context,reply,status) VALUES(?,?,?,?,?,?,'Answered')""",
               (ticket, booking["visitor"], product, "Departure change", f"Booking {booking['id']}", text))
    db.execute("INSERT OR IGNORE INTO resolutions(ticket,visitor) VALUES(?,?)", (ticket, booking["visitor"]))
    if not recipient:
        _hooks["ticket"](db, booking["visitor"], product,
                         "Call this traveller: their departure changed and there is no WhatsApp number on the booking.",
                         f"Booking {booking['id']} · {text}")


def whatsapp_request(notice, now=None):
    """Free-form text inside the 24-hour service window, otherwise the approved utility template.
    Returns None when live WhatsApp sending is not configured (the notice is kept as a preview)."""
    now = time.time() if now is None else now
    token = os.environ.get("WHATSAPP_ACCESS_TOKEN")
    sender = os.environ.get("WHATSAPP_PHONE_NUMBER_ID", "")
    version = os.environ.get("WHATSAPP_GRAPH_VERSION", "")
    if not (notice["recipient"] and token and sender.isdecimal() and re.fullmatch(r"v\d+\.\d+", version)):
        return None
    body = {"messaging_product": "whatsapp", "biz_opaque_callback_data": notice["id"], "to": notice["recipient"]}
    template = os.environ.get("MAINTENANCE_TEMPLATE")
    if notice["service_until"] and notice["service_until"] > now:
        body.update(type="text", text={"body": notice["text"]})
    elif template:
        # Template body: "Booking update from {{1}}: {{2}}". Variables cannot contain line breaks.
        body.update(type="template", template={
            "name": template, "language": {"code": os.environ.get("WHATSAPP_TEMPLATE_LANGUAGE", "en_US")},
            "components": [{"type": "body", "parameters": [
                {"type": "text", "text": notice["business"]},
                {"type": "text", "text": " ".join(notice["text"].split(": ", 1)[-1].split())}]}]})
    else:
        return None
    return Request(f"https://graph.facebook.com/{version}/{sender}/messages", data=json.dumps(body).encode(),
                   headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})


def deliver_notices(connect, now=None, opener=None, limit=20):
    opener = opener or urlopen
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        jobs = [dict(r) for r in db.execute("SELECT * FROM mt_notices WHERE status='queued' ORDER BY created_at LIMIT ?", (limit,))]
        for job in jobs:
            db.execute("UPDATE mt_notices SET status='sending' WHERE id=?", (job["id"],))
    for job in jobs:
        req = whatsapp_request(job, now)
        provider = None
        if req is None:
            status = "previewed"
        else:
            try:
                with opener(req, timeout=20) as response:
                    provider = json.load(response)["messages"][0]["id"]
                status = "sent"
            except HTTPError as exc:
                status = "rejected" if 400 <= exc.code < 500 else "queued"
            except (OSError, ValueError, KeyError, IndexError, TypeError):
                status = "queued"
        with connect() as db:
            db.execute("UPDATE mt_notices SET status=?,provider_id=? WHERE id=?", (status, provider, job["id"]))
            if status == "rejected":
                _hooks["ticket"](db, job["visitor"], job["product"], "WhatsApp could not deliver a departure change. Call this traveller.",
                                 f"Booking {job['booking']} · {job['text']}")
    return jobs


# ---------------------------------------------------------------- refunds

def _queue_refund(db, plan, booking, product, now):
    hold = db.execute("SELECT * FROM booking_holds WHERE booking=? AND status='paid'", (booking["id"],)).fetchone()
    if hold and hold["gateway"] in ("razorpay", "mock") and hold["payment_id"]:
        amount, gateway, payment, status = hold["total"], hold["gateway"], hold["payment_id"], "queued"
    else:
        amount = int(booking.get("total") or 0) - int(booking.get("discount") or 0)
        gateway, payment, status = "manual", None, "manual"
    refund = {"id": "R" + uuid.uuid4().hex[:15], "booking": booking["id"], "plan": plan, "visitor": booking["visitor"], "product": product,
              "amount": amount, "gateway": gateway, "payment_id": payment, "status": status, "created_at": now, "updated_at": now}
    db.execute(f"INSERT INTO mt_refunds({','.join(refund)}) VALUES({','.join('?' * len(refund))})", tuple(refund.values()))
    if gateway == "manual":
        _hooks["ticket"](db, booking["visitor"], product,
                         f"Refund {chat_booking.rupees(amount)} for a departure cancelled by equipment downtime. "
                         "There is no online payment on record, so refund it the way the traveller paid.",
                         f"Booking {booking['id']} · {booking['slot']} · {booking['guests']} guests")
    return refund


def _razorpay_refund(refund, opener):
    body = {"amount": refund["amount"] * 100, "speed": "normal", "receipt": refund["id"],
            "notes": {"refund": refund["id"], "booking": refund["booking"], "reason": "Equipment out of service"}}
    req = Request(f"{chat_booking.RAZORPAY_API}/payments/{refund['payment_id']}/refund", data=json.dumps(body).encode(),
                  method="POST", headers={"Authorization": chat_booking._razorpay_auth(), "Content-Type": "application/json",
                                          "X-Refund-Idempotency": refund["id"]})
    with opener(req, timeout=20) as response:
        return json.load(response)


def process_refunds(connect, ids=None, opener=None, now=None):
    """Send queued refunds to the gateway. Safe to repeat: Razorpay dedupes on the idempotency key."""
    opener = opener or urlopen
    now = time.time() if now is None else now
    with connect() as db:
        query = "SELECT * FROM mt_refunds WHERE status='queued'"
        rows = [dict(r) for r in db.execute(query + (f" AND id IN ({','.join('?' * len(ids))})" if ids else ""), tuple(ids or ()))]
    for refund in rows:
        provider, note = None, ""
        if refund["gateway"] == "mock":
            status, provider = "processed", "mockrefund_" + refund["id"][1:]
        elif refund["gateway"] == "razorpay" and chat_booking.gateway_name() == "razorpay":
            try:
                data = _razorpay_refund(refund, opener)
                provider, status = data["id"], {"processed": "processed", "failed": "failed"}.get(data.get("status"), "pending")
            except HTTPError as exc:
                if 400 <= exc.code < 500:
                    status, note = "failed", f"Gateway refused the refund (HTTP {exc.code})"
                else:
                    status = "queued"
            except (OSError, ValueError, KeyError, TypeError):
                status = "queued"
        else:
            status, note = "failed", "Razorpay keys are not configured on this server"
        with connect() as db:
            db.execute("UPDATE mt_refunds SET status=?,provider_id=COALESCE(?,provider_id),note=?,updated_at=? WHERE id=? AND status='queued'",
                       (status, provider, note, now, refund["id"]))
            if status == "failed":
                _refund_failed(db, refund, note)
    return rows


def _refund_failed(db, refund, note):
    _hooks["ticket"](db, refund["visitor"], refund["product"], f"Refund of {chat_booking.rupees(refund['amount'])} failed. Refund this traveller manually.",
                     f"Booking {refund['booking']} · payment {refund['payment_id'] or 'none'} · {note}")


def refund_event(db, payload, now=None):
    """Apply a verified Razorpay refund.processed / refund.failed webhook."""
    now = time.time() if now is None else now
    event = payload.get("event", "")
    entity = payload.get("payload", {}).get("refund", {}).get("entity", {})
    status = {"refund.processed": "processed", "refund.failed": "failed"}.get(event)
    if not status or not entity.get("id"):
        return
    row = db.execute("SELECT * FROM mt_refunds WHERE provider_id=? AND status IN ('pending','queued')", (entity["id"],)).fetchone()
    if row:
        db.execute("UPDATE mt_refunds SET status=?,updated_at=? WHERE id=?", (status, now, row["id"]))
        if status == "failed":
            _refund_failed(db, dict(row), "Razorpay reported the refund failed")


# ---------------------------------------------------------------- operator view

def _own(db, vendor, product):
    if product not in _hooks["catalogue"](db) or _hooks["owner"](product, db) != vendor:
        raise ValueError("Choose an experience from this business.")


def state(db, vendor, product):
    _own(db, vendor, product)
    fleet = _fleet(db, product)
    outages = [dict(o, extra_times=json.loads(o["extra_times"])) for o in _active_outages(db, product)]
    slots = _slots(db, product)
    changes = {}
    for r in db.execute("""SELECT c.slot,c.base_capacity FROM mt_slot_changes c JOIN mt_outages o ON o.id=c.outage
            WHERE o.product=? AND o.status='active'""", (product,)):
        changes.setdefault(r["slot"], r["base_capacity"])
    days = {}
    for s in slots:
        if s["cancelled"]:
            continue
        d = days.setdefault(s["day"], {"day": s["day"], "rounds": 0, "normal": 0, "capacity": 0, "booked": 0})
        d["rounds"] += 1
        d["normal"] += changes.get(s["id"], s["capacity"])
        d["capacity"] += s["capacity"]
        d["booked"] += s["capacity"] - s["remaining"]
    plan_row = db.execute("SELECT * FROM mt_plans WHERE product=? AND vendor=? AND status='draft' ORDER BY created_at DESC LIMIT 1",
                          (product, vendor)).fetchone()
    plan = None
    if plan_row:
        items = _items(db, plan_row["id"])
        ledger = _ledger(db, plan_row["id"], items)
        arriving = {}
        for i in items:
            if i["to_slot"] and i["to_slot"].split("/")[1] != i["from_slot"].split("/")[1]:
                arriving[i["to_slot"].split("/")[1]] = arriving.get(i["to_slot"].split("/")[1], 0) + i["guests"]
        for day, n in arriving.items():
            if day in days:
                days[day]["carried_in"] = n
        out = []
        for i in items:
            options = _candidates(_ledger(db, plan_row["id"], items, skip=i["id"]), i, ("delay", "extra_round", "next_day"))
            out.append(dict(i, options=options))
        problems = _problems(db, plan_row["id"], items)
        extras = [dict(r) for r in db.execute("SELECT * FROM mt_extra_rounds WHERE plan=?", (plan_row["id"],))
                  if any(i["to_slot"] == r["slot"] for i in items)]
        plan = dict(plan_row, items=out, problems=problems, extra_rounds=extras,
                    summary={c: sum(1 for i in items if i["choice"] == c) for c in CHOICES})
    recent = db.execute("SELECT * FROM mt_plans WHERE product=? AND vendor=? AND status='approved' ORDER BY decided_at DESC LIMIT 1",
                        (product, vendor)).fetchone()
    history = None
    if recent:
        history = dict(recent,
                       notices=[dict(r) for r in db.execute("SELECT booking,status,text FROM mt_notices WHERE plan=?", (recent["id"],))],
                       refunds=[dict(r) for r in db.execute("SELECT booking,amount,gateway,status,note FROM mt_refunds WHERE plan=?", (recent["id"],))])
    return {"fleet": fleet, "outages": outages, "days": sorted(days.values(), key=lambda d: d["day"]),
            "plan": plan, "last_plan": history, "labels": LABELS, "horizon_days": _horizon_days()}


def handle(db, vendor, data, now=None):
    """Route a maintenance-* action from the operator workspace. Returns (result, refunds, released_holds)."""
    action = data.get("action")
    product = data.get("product", "")
    refunds, released = [], []
    if action == "maintenance-state":
        pass
    elif action == "maintenance-fleet":
        set_fleet(db, vendor, product, data.get("units"), data.get("unit_label"))
    elif action == "maintenance-outage":
        out = report_outage(db, vendor, product, data.get("units_down"), data.get("start_day"), data.get("start_time"),
                            data.get("end_day"), data.get("end_time"), data.get("reason", ""), data.get("extra_times", []), now)
        released = out["released_holds"]
    elif action == "maintenance-end":
        end_outage(db, vendor, str(data.get("outage", "")), now)
    elif action == "maintenance-replan":
        _own(db, vendor, product)
        replan(db, vendor, str(data.get("outage", "")), now)
    elif action == "maintenance-choose":
        choose(db, vendor, str(data.get("item", "")), data.get("choice"), data.get("slot"))
    elif action == "maintenance-discard":
        discard(db, vendor, str(data.get("plan", "")))
    elif action == "maintenance-approve":
        refunds = approve(db, vendor, str(data.get("plan", "")), now)
    else:
        raise ValueError("Unknown action.")
    return state(db, vendor, product), refunds, released
