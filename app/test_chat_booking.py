"""Chat booking: real slots, seat holds, explicit price confirmation, payment-confirmed bookings."""
import hashlib
import hmac
import io
import json
import os
import re
import tempfile
import threading
import time
import unittest
from pathlib import Path
from urllib import error, request
from unittest.mock import patch

import chat_booking
import server

VENDOR, PRODUCT = "rocks", "rocks-raft"


class ChatBooking(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        db = patch.object(server, "DB", Path(self.temp.name) / "demo.sqlite")
        db.start(); self.addCleanup(db.stop)
        env = patch.dict(os.environ, {"ENCORE_GROQ_ENDPOINT": "", "GROQ_API_KEY": "", "RAZORPAY_KEY_ID": "",
                                      "RAZORPAY_KEY_SECRET": "", "RAZORPAY_WEBHOOK_SECRET": "", "ENCORE_HOLD_MINUTES": "20"})
        env.start(); self.addCleanup(env.stop)
        server.initialize()

        class Quiet(server.Handler):
            def log_request(self, *args): pass
        self.http = server.ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
        threading.Thread(target=self.http.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        self.addCleanup(self.http.server_close); self.addCleanup(self.http.shutdown)
        self.base = f"http://127.0.0.1:{self.http.server_port}"
        os.environ["ENCORE_PUBLIC_URL"] = self.base

    def post(self, path, body, headers=None):
        req = request.Request(self.base + path, body, headers or {"Content-Type": "application/json"})
        try:
            with request.urlopen(req, timeout=5) as r:
                return r.status, r.read().decode()
        except error.HTTPError as e:
            return e.code, e.read().decode()

    def action(self, **data):
        status, body = self.post("/api/action", json.dumps(dict({"visitor": "traveller"}, **data)).encode())
        self.assertEqual(status, 200, body)
        return json.loads(body)

    def say(self, text, visitor="traveller", product=PRODUCT):
        return self.action(action="chat-booking", vendor=VENDOR, product=product, text=text, visitor=visitor)

    def remaining(self, slot):
        with server.connection() as db:
            return next(s["remaining"] for s in server.inventory(db) if s["id"] == slot)

    def first_slot(self):
        with server.connection() as db:
            return next(s for s in server.inventory(db) if s["product"] == PRODUCT)["id"]

    def hold_for(self, guests=3, visitor="traveller"):
        self.say("I want to book", visitor)
        offer = self.say(f"{guests} people, youngest 20", visitor)
        self.assertIn("1. ", offer["reply"])
        held = self.say("1", visitor)
        self.assertIn("Reply YES", held["reply"])
        return held

    def test_non_booking_messages_pass_through(self):
        self.assertFalse(self.say("what is the price?")["handled"])
        self.assertFalse(self.say("cancel my booking")["handled"])

    def test_full_flow_confirms_only_after_payment(self):
        slot = self.first_slot()
        start = self.remaining(slot)
        held = self.hold_for(3)
        self.assertIn("₹4,500", held["reply"])
        self.assertEqual(self.remaining(slot), start - 3, "held seats are unavailable to others")
        self.assertIsNone(held.get("link"), "no link before the traveller accepts the price")
        paying = self.say("yes")
        self.assertRegex(paying["link"], r"/pay/H[0-9a-f]{15}\?t=")
        self.assertIn("₹4,500", paying["reply"])
        with server.connection() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0], 0, "no booking before payment")
        path = paying["link"][len(self.base):]
        status, page = self.post(path, b"", {"Content-Type": "application/x-www-form-urlencoded"})
        self.assertEqual(status, 200)
        self.assertIn("Paid.", page)
        state = self.action(action="chat-booking-status", hold=held["hold"])
        self.assertEqual(state["status"], "paid")
        self.assertIn("confirmed", state["message"])
        with server.connection() as db:
            booking = db.execute("SELECT * FROM bookings").fetchone()
        self.assertEqual((booking["slot"], booking["guests"], booking["total"], booking["status"]), (slot, 3, 4500, "Confirmed"))
        self.assertEqual(self.remaining(slot), start - 3)
        # Paying twice does not double-book.
        self.post(path, b"", {"Content-Type": "application/x-www-form-urlencoded"})
        with server.connection() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0], 1)

    def test_only_explicit_yes_sends_link(self):
        self.hold_for(2)
        for text in ("maybe", "what time is it", "sounds good I guess"):
            reply = self.say(text)
            self.assertIsNone(reply.get("link"))
            self.assertIn("reply YES", reply["reply"])

    def test_no_releases_seats(self):
        slot = self.first_slot()
        start = self.remaining(slot)
        self.hold_for(4)
        self.assertIn("released", self.say("no")["reply"])
        self.assertEqual(self.remaining(slot), start)

    def test_expired_hold_frees_seats_and_link(self):
        slot = self.first_slot()
        start = self.remaining(slot)
        held = self.hold_for(2)
        link = self.say("yes")["link"]
        expired = server.expire_and_notify(now=time.time() + 21 * 60)
        self.assertEqual([h["id"] for h in expired], [held["hold"]])
        self.assertEqual(self.remaining(slot), start)
        status, page = self.post(link[len(self.base):], b"", {"Content-Type": "application/x-www-form-urlencoded"})
        self.assertIn("no longer active", page)
        with server.connection() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0], 0)
        self.assertIn("closed", self.say("yes")["reply"])

    def test_holds_block_overbooking(self):
        slot = self.first_slot()
        capacity = self.remaining(slot)
        self.say("book", "a"); self.say(f"{capacity} people youngest 30", "a"); self.say("1", "a")
        self.assertEqual(self.remaining(slot), 0)
        self.say("book", "b")
        offer = self.say("2 people youngest 30", "b")
        self.assertNotIn(server.chat_booking.pretty_day(slot.split("/")[1]) + " at " + slot.split("/")[2], offer["reply"].split("\n")[1])
        with self.assertRaises(AssertionError):
            self.action(action="book", reference="direct-1", slot=slot, guests=1, age=30, confirmed=True)

    def test_age_and_weight_rules(self):
        self.say("book")
        self.assertIn("minimum age", self.say("2 people youngest 12")["reply"])
        with server.connection() as db:
            db.execute("INSERT OR IGNORE INTO slots(id,product,day,time,capacity) SELECT 'splash-jump/'||day||'/09:00','splash-jump',day,'09:00',8 FROM slots LIMIT 1")
        ask = self.action(action="chat-booking", vendor="splash", product="splash-jump", text="book for 2 people, youngest 25")
        self.assertIn("weight", ask["reply"])
        bad = self.action(action="chat-booking", vendor="splash", product="splash-jump", text="60, 130")
        self.assertIn("between 45 and 105", bad["reply"])
        ok = self.action(action="chat-booking", vendor="splash", product="splash-jump", text="60, 80")
        self.assertIn("1. ", ok["reply"])

    def test_paid_after_slot_closed_goes_to_refund(self):
        held = self.hold_for(2)
        self.say("yes")
        with server.connection() as db:
            db.execute("UPDATE slots SET cancelled=1 WHERE id=?", (chat_booking.get_hold(db, held["hold"])["slot"],))
            settled = chat_booking.settle(db, held["hold"], 3000 * 100, "pay_x")
            self.assertEqual(settled["status"], "refund_due")
            self.assertEqual(db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0], 0)
            self.assertTrue(db.execute("SELECT 1 FROM tickets WHERE question LIKE 'Payment received%'").fetchone())


class WhatsAppBooking(ChatBooking):
    def wa(self, text, n=[0]):
        n[0] += 1
        with server.connection() as db:
            pending = server.receive_whatsapp_text(db, {"from": "919800000001", "id": f"wamid.{n[0]}", "type": "text",
                                                        "timestamp": str(int(time.time())), "text": {"body": text}}, "secret")
        if pending:
            server.whatsapp_link(pending)
        with server.connection() as db:
            return db.execute("SELECT reply FROM wa_jobs ORDER BY rowid DESC LIMIT 1").fetchone()["reply"]

    def test_whatsapp_conversation(self):
        with patch.dict(os.environ, {"AIDEX_WHATSAPP_ENABLED": "1", "WHATSAPP_INBOUND_VENDOR": VENDOR}):
            with server.connection() as db:
                db.execute("INSERT OR IGNORE INTO reply_routes VALUES(?, 'WhatsApp')", (VENDOR,))
            self.assertIn("How many guests", self.wa("I want to book rafting"))
            self.assertIn("Reply with the slot number", self.wa("2 log, youngest 19 saal"))
            self.assertIn("Reply YES", self.wa("1"))
            reply = self.wa("haan")
            self.assertRegex(reply, r"Pay ₹3,000 securely here: http\S+/pay/H[0-9a-f]{15}\?t=")
            link = re.search(r"(/pay/\S+)", reply).group(1)
            self.post(link, b"", {"Content-Type": "application/x-www-form-urlencoded"})
            with server.connection() as db:
                last = db.execute("SELECT reply FROM wa_jobs ORDER BY rowid DESC LIMIT 1").fetchone()["reply"]
                self.assertIn("is confirmed", last)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0], 1)


class FakeRazorpay:
    def __init__(self):
        self.requests = []

    def __call__(self, req, timeout=0):
        body = json.loads(req.data or b"{}")
        self.requests.append((req.full_url, body, req.get_header("Authorization")))
        if req.full_url.endswith("/cancel"):
            return io.BytesIO(b"{}")
        return io.BytesIO(json.dumps({"id": "plink_test123", "reference_id": body["reference_id"],
                                      "short_url": "https://rzp.io/i/test123", "status": "created"}).encode())


class RazorpayGateway(ChatBooking):
    def setUp(self):
        super().setUp()
        env = patch.dict(os.environ, {"RAZORPAY_KEY_ID": "rzp_test_k", "RAZORPAY_KEY_SECRET": "s3cret", "RAZORPAY_WEBHOOK_SECRET": "whsec"})
        env.start(); self.addCleanup(env.stop)
        self.fake = FakeRazorpay()
        opener = patch.object(chat_booking, "urlopen", self.fake)
        opener.start(); self.addCleanup(opener.stop)

    def webhook(self, payload, secret="whsec", event_id="evt_1"):
        body = json.dumps(payload).encode()
        sig = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        return self.post("/webhooks/razorpay", body, {"Content-Type": "application/json",
                                                      "X-Razorpay-Signature": sig, "X-Razorpay-Event-Id": event_id})

    def paid(self, hold, amount):
        return {"event": "payment_link.paid", "payload": {
            "payment_link": {"entity": {"id": "plink_test123", "reference_id": hold, "status": "paid", "amount_paid": amount, "currency": "INR"}},
            "payment": {"entity": {"id": "pay_abc", "amount": amount, "status": "captured"}}}}

    # The mock page is replaced by Razorpay in this class.
    def test_full_flow_confirms_only_after_payment(self):
        held = self.hold_for(3)
        paying = self.say("yes")
        self.assertEqual(paying["link"], "https://rzp.io/i/test123")
        url, body, auth = self.fake.requests[0]
        self.assertTrue(url.endswith("/v1/payment_links"))
        self.assertEqual((body["amount"], body["currency"], body["reference_id"], body["accept_partial"]), (450000, "INR", held["hold"], False))
        self.assertGreaterEqual(body["expire_by"], time.time() + 15 * 60)
        self.assertTrue(auth.startswith("Basic "))
        self.assertEqual(self.webhook(self.paid(held["hold"], 450000), secret="wrong")[0], 403)
        self.assertEqual(self.webhook(self.paid(held["hold"], 450000))[0], 200)
        self.assertEqual(self.webhook(self.paid(held["hold"], 450000), event_id="evt_2")[0], 200)
        with server.connection() as db:
            rows = db.execute("SELECT guests,total,status FROM bookings").fetchall()
        self.assertEqual([tuple(r) for r in rows], [(3, 4500, "Confirmed")])

    def test_amount_mismatch_goes_to_operator(self):
        held = self.hold_for(2)
        self.say("yes")
        self.webhook(self.paid(held["hold"], 100))
        with server.connection() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0], 0)
            self.assertEqual(chat_booking.get_hold(db, held["hold"])["status"], "review")

    def test_expired_hold_frees_seats_and_link(self):
        held = self.hold_for(2)
        self.say("yes")
        server.expire_and_notify(now=time.time() + 21 * 60)
        self.assertTrue(self.fake.requests[-1][0].endswith("/payment_links/plink_test123/cancel"))
        self.assertEqual(self.post(f"/pay/{held['hold']}?t=x", b"", {"Content-Type": "text/plain"})[0], 404)

    def test_mock_page_disabled(self):
        held = self.hold_for(1)
        self.say("yes")
        self.assertEqual(self.post(f"/pay/{held['hold']}", b"", {"Content-Type": "text/plain"})[0], 404)


if __name__ == "__main__":
    unittest.main()
