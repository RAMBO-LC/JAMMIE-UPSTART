"""Issue email-bound invitations to existing marketplace operators."""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import secrets
import json
import os
import uuid
from datetime import date
import re


def initialize(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS businesses(id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_uid TEXT NOT NULL UNIQUE);
        CREATE TABLE IF NOT EXISTS business_listings(id TEXT PRIMARY KEY, vendor TEXT NOT NULL UNIQUE, details TEXT NOT NULL);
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
    if not claims.get("email_verified") and not os.environ.get("FIREBASE_AUTH_EMULATOR_HOST"):
        raise ValueError("Verify your email before accepting an invitation to an existing business.")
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


def register(db, claims, data, catalog, clean):
    """Called inside the server's write transaction; identity comes from verified auth."""
    existing = workspace(db, claims)
    if existing and (claims.get("operator_vendor") or db.execute(
            "SELECT 1 FROM businesses WHERE owner_uid=?", (claims["uid"],)).fetchone()):
        return existing
    import workspace_services
    value = workspace_services.profile(data)
    from vendor_desk import vendors
    if any(value['business_name'].casefold()==v.casefold() for v in vendors(db).values()):
        raise ValueError('Choose a distinct business name.')
    vendor = 'business-' + uuid.uuid4().hex
    name = value['business_name']
    db.execute('INSERT INTO businesses VALUES(?,?,?)', (vendor,name,claims['uid']))
    db.execute('INSERT INTO operator_members VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET vendor=excluded.vendor', (claims['uid'],vendor))
    db.execute('INSERT INTO vendor_profiles VALUES(?,?)', (vendor,json.dumps(value)))
    db.execute('INSERT INTO desk_settings(vendor,handoff_owner) VALUES(?,?)', (vendor,name[:55]+' desk'))
    db.execute("INSERT INTO bot_profiles(vendor,name,greeting,theme,avatar) VALUES(?,?,?,'river','compass')", (vendor,name[:42]+' guide','Welcome to '+name+'. How can we help?'))
    return vendor
