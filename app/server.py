"""Local-only fictional adventure booking demo. Run python3 server.py."""
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs
import json
import mimetypes
import re
import sqlite3
import sys
import uuid
import vendor_desk

ROOT = Path(__file__).resolve().parent
DB = ROOT / ".demo.sqlite3"
CATALOG = json.loads((ROOT / "catalog.json").read_text())
PRODUCT = {p["id"]: p for p in CATALOG}


def connection():
    db = sqlite3.connect(DB, timeout=10)
    db.row_factory = sqlite3.Row
    return db


def initialize():
    with connection() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS slots(id TEXT PRIMARY KEY, product TEXT, day TEXT, time TEXT, capacity INTEGER, cancelled INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY, visitor TEXT, slot TEXT, guests INTEGER, age INTEGER, total INTEGER, status TEXT);
        CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY, visitor TEXT, product TEXT, question TEXT, context TEXT, reply TEXT DEFAULT '', status TEXT DEFAULT 'Open', hold INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS memory(visitor TEXT PRIMARY KEY, product TEXT DEFAULT '', preference TEXT DEFAULT '');
        """)
        vendor_desk.initialize(db)
        for p in CATALOG:
            for offset in range(4):
                day = str(date.today() + timedelta(days=offset + 1))
                hours = ["06:30", "08:00"] if p["id"] == "balloon" else ["17:00", "18:00"] if p["id"] == "aarti" else ["09:00", "14:00"]
                for i, hour in enumerate(hours):
                    sid = f"{p['id']}/{day}/{hour}"
                    db.execute("INSERT OR IGNORE INTO slots(id,product,day,time,capacity) VALUES(?,?,?,?,?)", (sid, p["id"], day, hour, [8, 4][i]))


def inventory(db):
    return [dict(r) for r in db.execute("""
        SELECT s.*, capacity-COALESCE(SUM(CASE WHEN b.status='Confirmed' THEN b.guests ELSE 0 END),0) AS remaining
        FROM slots s LEFT JOIN bookings b ON b.slot=s.id WHERE s.day>=?
        GROUP BY s.id ORDER BY s.day,s.time,s.product""", (str(date.today()),))]


def snapshot(db, visitor, desk):
    where, args = ("", ()) if desk else (" WHERE visitor=?", (visitor,))
    def rows(table):
        return [dict(r) for r in db.execute(f"SELECT * FROM {table}{where} ORDER BY rowid DESC", args)]
    return dict(vendors=vendor_desk.VENDORS,profiles=vendor_desk.profiles(db),products=[dict(p,vendor=vendor_desk.owner(p["id"])) for p in CATALOG], slots=inventory(db), bookings=rows("bookings"), tickets=rows("tickets"), memories=rows("memory"))


def clean(value, limit=500):
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit:
        raise ValueError("Enter a valid value and try again.")
    return value.strip()


def change(db, data, visitor):
    action = data.get("action")
    product = data.get("product", "")
    if product and product not in PRODUCT:
        raise ValueError("Select an experience from the catalogue.")
    if action == "book":
        ref = clean(data.get("reference"), 60)
        existing = db.execute("SELECT * FROM bookings WHERE id=? AND visitor=?", (ref,visitor)).fetchone()
        if existing:
            return
        slot = next((s for s in inventory(db) if s["id"] == data.get("slot")), None)
        size, age = data.get("guests"), data.get("age")
        if type(size) is not int or not 1 <= size <= 30 or type(age) is not int or not 1 <= age <= 110:
            raise ValueError("Enter the group size and the youngest guest’s age.")
        if not slot or slot["cancelled"] or slot["remaining"] < size:
            raise ValueError("This slot cannot fit your group. Please select another departure.")
        held = db.execute("SELECT 1 FROM tickets WHERE visitor=? AND product=? AND hold=1", (visitor,slot["product"])).fetchone()
        if held:
            raise ValueError("The operator must clear your pending booking check for this experience.")
        p = PRODUCT[slot["product"]]
        if age < p["age"]:
            raise ValueError(f"The minimum guest age for this demo experience is {p['age']}.")
        db.execute("INSERT INTO bookings VALUES(?,?,?,?,?,?,?)", (ref, visitor, slot["id"], size, age, size*p["price"], "Confirmed"))
    elif action == "question":
        db.execute("INSERT INTO tickets(id,visitor,product,hold,question,context) VALUES(?,?,?,?,?,?)", (str(uuid.uuid4()), visitor, product, int(bool(product)), clean(data.get("question")), clean(data.get("context","General enquiry"), 400)))
    elif action == "reply":
        if "vendor" in data:
            ticket = db.execute("SELECT * FROM tickets WHERE id=?", (data.get("id"),)).fetchone()
            if not ticket or not vendor_desk.owns_ticket(data["vendor"], ticket):
                raise ValueError("Choose an enquiry from this business.")
        updated=db.execute("UPDATE tickets SET reply=?,status='Answered',hold=CASE WHEN ? THEN 0 ELSE hold END WHERE id=?", (clean(data.get("reply")),data.get("clear") is True,data.get("id")))
        if not updated.rowcount:
            raise ValueError("This enquiry has already been updated.")
    elif action == "memory":
        db.execute("INSERT OR IGNORE INTO memory(visitor) VALUES(?)",(visitor,))
        if "preference" in data:
            pref=data["preference"]
            if not isinstance(pref,str) or len(pref)>250: raise ValueError("Use up to 250 characters.")
            db.execute("UPDATE memory SET preference=? WHERE visitor=?",(pref.strip(),visitor))
        if "product" in data:
            db.execute("UPDATE memory SET product=? WHERE visitor=?",(product,visitor))
    elif action == "set-capacity":
        slot = next((s for s in inventory(db) if s["id"] == data.get("slot")), None)
        if not slot or slot["cancelled"] or vendor_desk.owner(slot["product"]) != data.get("vendor"):
            raise ValueError("Choose an open departure for this business.")
        capacity = data.get("capacity")
        booked = slot["capacity"] - slot["remaining"]
        if slot["capacity"] != data.get("previous"):
            raise ValueError("Capacity has changed. Refresh the departures and try again.")
        if type(capacity) is not int or not 0 <= capacity <= 999:
            raise ValueError("Enter a total seat capacity between 0 and 999.")
        if capacity < booked:
            raise ValueError(f"This departure has {booked} confirmed seats. Set capacity to at least {booked}.")
        db.execute("UPDATE slots SET capacity=? WHERE id=?", (capacity, slot["id"]))
    elif action == "cancel-slot":
        sid = data.get("slot")
        slot = db.execute("SELECT * FROM slots WHERE id=? AND cancelled=0",(sid,)).fetchone()
        if not slot: raise ValueError("This departure is already closed.")
        if "vendor" in data and vendor_desk.owner(slot["product"]) != data["vendor"]:
            raise ValueError("Choose a departure from this business.")
        db.execute("UPDATE slots SET cancelled=1 WHERE id=?",(sid,))
        for b in db.execute("SELECT * FROM bookings WHERE slot=? AND status='Confirmed'",(sid,)).fetchall():
            db.execute("UPDATE bookings SET status='Cancelled by operator' WHERE id=?",(b["id"],))
            db.execute("INSERT INTO tickets(id,visitor,product,question,context) VALUES(?,?,?,?,?)",(str(uuid.uuid4()),b["visitor"],slot["product"],"My departure was cancelled. What alternatives can you offer?", f"Booking {b['id']} · {slot['day']} {slot['time']} · {b['guests']} guests"))
    else:
        raise ValueError("Unknown action.")


class Handler(BaseHTTPRequestHandler):
    def send_content(self, status, content_type, body):
        self.send_response(status)
        self.send_header("Content-Type",content_type)
        self.send_header("Content-Length",str(len(body)))
        self.send_header("Cache-Control","no-store" if content_type.startswith("application/json") else "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def api(self, status, obj):
        self.send_content(status, "application/json; charset=utf-8", json.dumps(obj).encode())

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/api/state":
            q = parse_qs(url.query)
            with connection() as db:
                self.api(200,snapshot(db,q.get("visitor",[""])[0],q.get("desk")==["1"]))
            return
        path = url.path.lstrip("/") or "index.html"
        if path not in {"index.html","app.js","style.css","business.html","business.js","business.css"} and not re.fullmatch(r"assets/[a-z0-9-]+\.(avif|webp|png)",path):
            self.send_error(404);return
        file = ROOT / path
        if not file.is_file(): self.send_error(404);return
        self.send_content(200,mimetypes.guess_type(file.name)[0] or "application/octet-stream",file.read_bytes())

    def do_POST(self):
        if self.path != "/api/action": self.send_error(404);return
        try:
            if self.headers.get_content_type() != "application/json": raise ValueError("Expected a JSON request.")
            length=int(self.headers.get("Content-Length","0"))
            if not 0<length<=8192: raise ValueError("Invalid request size.")
            data=json.loads(self.rfile.read(length))
            visitor=clean(data.get("visitor"),60)
            with connection() as db:
                db.execute("BEGIN IMMEDIATE")
                if data.get("action") in {"vendor-desk","vendor-answer","vendor-save","vendor-profile"}:
                    result=vendor_desk.handle(db,data,PRODUCT,clean)
                    if data["action"] == "vendor-desk":
                        result["slots"] = [s for s in inventory(db) if vendor_desk.owner(s["product"]) == data["vendor"]]
                else:
                    change(db,data,visitor)
                    result={"ok":True}
            self.api(200,result)
        except (ValueError, TypeError, AttributeError, sqlite3.IntegrityError) as e:
            self.api(400,{"error":str(e)})


if __name__ == "__main__":
    initialize()
    port=int(sys.argv[1]) if len(sys.argv)>1 else 8787
    print(f"Adventure storefront running at http://127.0.0.1:{port}",flush=True)
    ThreadingHTTPServer(("127.0.0.1",port), Handler).serve_forever()
