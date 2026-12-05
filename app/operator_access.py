"""Issue email-bound invitations to existing marketplace operators."""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import secrets


def initialize(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS operator_invites(
            digest TEXT PRIMARY KEY, vendor TEXT NOT NULL, email TEXT NOT NULL, expires TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS operator_members(uid TEXT PRIMARY KEY, vendor TEXT NOT NULL);
    """)


def issue(db, vendor, email):
    code = secrets.token_urlsafe(24)
    db.execute("INSERT INTO operator_invites VALUES (?,?,?,?)", (
        hashlib.sha256(code.encode()).hexdigest(), vendor, email.strip().casefold(),
        (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()))
    return code


def workspace(db, claims):
    if claims.get("operator_vendor"):
        return claims["operator_vendor"]
    row = db.execute("SELECT vendor FROM operator_members WHERE uid=?", (claims["uid"],)).fetchone()
    return row[0] if row else None


def activate(db, claims, code):
    existing = workspace(db, claims)
    if existing:
        return existing
    digest = hashlib.sha256(code.encode()).hexdigest()
    row = db.execute("""SELECT vendor FROM operator_invites
        WHERE digest=? AND email=? AND expires>?""",
        (digest, claims["email"].strip().casefold(), datetime.now(timezone.utc).isoformat())).fetchone()
    if not row:
        raise ValueError("Use an unexpired invitation issued for your verified email address.")
    db.execute("INSERT INTO operator_members VALUES (?,?)", (claims["uid"], row[0]))
    db.execute("DELETE FROM operator_invites WHERE digest=?", (digest,))
    return row[0]


if __name__ == "__main__":
    import os
    import sqlite3
    from vendor_desk import VENDORS
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vendor", choices=VENDORS)
    parser.add_argument("email")
    args = parser.parse_args()
    with sqlite3.connect(os.environ["AIDEX_DB"]) as db:
        initialize(db)
        print(issue(db, args.vendor, args.email))
