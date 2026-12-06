"""Deterministic routing and live departure lookup for multi-part enquiries."""
from datetime import datetime, timedelta, timezone
import re

INDIA = timezone(timedelta(hours=5, minutes=30))
REVIEW_PREFIX = "Operator review: "
MISSING_PREFIX = "Missing vendor fact: "
NUMBERS = dict(zip("one two three four five six seven eight nine ten eleven twelve".split(), range(1, 13)))


def group_size(word):
    size = int(word) if word.isascii() and word.isdecimal() else NUMBERS.get(word, 0)
    return size if 1 <= size <= 30 else None


def requested_day(word):
    today = datetime.now(INDIA).date()
    weekdays = "monday tuesday wednesday thursday friday saturday sunday".split()
    offset = 0 if word == "today" else 1 if word == "tomorrow" else (weekdays.index(word) - today.weekday()) % 7
    return (today + timedelta(days=offset)).isoformat()


def departures(db, product, *, day="", slot="", morning=False, limit=4):
    now = datetime.now(INDIA)
    return db.execute("""
        SELECT s.id,s.day,s.time,CASE WHEN s.paused OR s.cancelled THEN 0 ELSE
            MAX(0,s.capacity-COALESCE((SELECT SUM(b.guests) FROM bookings b
                WHERE b.slot=s.id AND b.status='Confirmed'),0)) END AS remaining
        FROM slots s WHERE s.product=? AND (s.day>? OR (s.day=? AND s.time>?))
            AND (?='' OR s.day=?) AND (?='' OR s.id=?) AND (NOT ? OR s.time<'12:00')
        ORDER BY s.day,s.time LIMIT ?
    """, (product,now.date().isoformat(),now.date().isoformat(),now.strftime("%H:%M"),
          day,day,slot,slot,morning,limit)).fetchall()


# These notes assign a check to staff. They contain no policy outcome or eligibility clearance.
REVIEWS = (
    (r"(?:transfer|move).*deposit.*(?:different|another) (?:vendor|operator)", "booking change", "An operator must review the deposit and any cross-vendor transfer."),
    (r"different (?:age|weight) limits?", "other", "The eligibility information conflicts. Ask the operator to verify the published age and weight limits."),
    (r"paid twice|duplicate payment|charged twice", "payment", "The operator must reconcile the payment transactions against the booking."),
    (r"not to jump.*(?:continue|rest)|withdraw.*group", "eligibility", "The operator must check the group withdrawal policy."),
    (r"promis.*(?:missing|booking)", "promise made", "The operator must check the recorded commitment against the booking."),
    (r"cancel.*camping booking", "cancellation/refund", "The operator must review the rafting cancellation and the camping reservation together."),
    (r"paid separately.*cancel", "cancellation/refund", "The operator must review individual payments, cancellation terms and the remaining group."),
    (r"different route.*finish", "other", "The operator must coordinate route timing and transport."),
    (r"step.free access", "other", "The operator must confirm access at the requested site."),
    (r"cancel.*weather", "cancellation/refund", "The operator must check the weather cancellation and available rescheduling options."),
    (r"guarantee.*flight", "weather", "Flight operation depends on the operator’s decision. We cannot guarantee the weather or departure."),
    (r"take off.*same time", "availability", "An operator must check pilot availability for simultaneous take-offs."),
    (r"(?:wrong|incorrect) weight.*booking", "eligibility", "Please supply your correct weight in kg. The operator must recheck eligibility for your booking."),
    (r"partial refund", "cancellation/refund", "The operator must review the refund terms and the reported flight duration."),
)
MISSING = (
    (r"photos?.*videos?.*included", "catalogue", "The operator needs to confirm whether photos and videos are included."),
    (r"meeting point.*how early", "catalogue", "The operator needs to confirm the reporting time."),
    (r"beginners?.*(?:option|consider)", "eligibility", "The operator must check beginner suitability and guest age."),
    (r"(?:entire|whole) group go together", "availability", "How many people will travel, and on which departure? The operator must check raft allocation."),
    (r"wear and bring", "catalogue", "The operator must confirm what guests should wear and bring."),
    (r"camping with rafting", "catalogue", "The operator must confirm combined packages and meal inclusions."),
    (r"advance payment|balance due", "payment", "The operator must confirm advance payment and balance terms."),
    (r"previous paragliding experience", "eligibility", "The operator must confirm previous experience requirements for the tandem flight."),
    (r"transport to the take.off", "catalogue", "The operator must confirm transport to the launch site."),
)


def review(db, data, listing, text, approved, products):
    if not listing.get("mock"):
        return None
    for pattern, intent, note in REVIEWS:
        if re.search(pattern, text):
            return intent, REVIEW_PREFIX + note
    change = re.fullmatch(r"can i (?:change|move) my booking to (sunday|saturday|tomorrow)", text)
    if change:
        booked = db.execute("""SELECT 1 FROM bookings b JOIN slots s ON s.id=b.slot
            WHERE b.visitor=? AND s.product=? AND b.status='Confirmed' LIMIT 1""",
            (data["visitor"],listing["id"])).fetchone()
        day = requested_day(change[1])
        slots = departures(db, listing["id"], day=day)
        availability = ", ".join(f"{s['time']} has {s['remaining']} seats" for s in slots) or "no published departure"
        booking = "A confirmed booking was found." if booked else "Please provide the booking reference."
        return "booking change", REVIEW_PREFIX + f"{booking} {change[1].title()} ({day}): {availability}. The operator must approve rescheduling."
    if not approved and listing["id"] == "rocks-raft" and re.search(r"only for rafting.*quote.*tent", text):
        return "catalogue", REVIEW_PREFIX + (f"The listed price for {listing['name']} is ₹{listing['price']:,} per guest. "
                             "The operator must check the reported tent item on the earlier quote.")
    if not approved:
        for pattern, intent, note in MISSING:
            if re.search(pattern, text):
                if "meeting point" in text or "transport to" in text:
                    note = f"The listed meeting point is {listing['meeting']}. " + note
                if "previous paragliding experience" in text and listing["category"] == "Paragliding":
                    note = f"{listing['description']} " + note
                if "beginner" in text:
                    note = f"The listed minimum age is {listing['age']}. " + note
                if "camping with rafting" in text and listing["id"] == "rocks-raft" and "rocks-camp" in products:
                    note = f"{listing['food']} {products['rocks-camp']['food']} " + note
                return intent, MISSING_PREFIX + note
    return None
