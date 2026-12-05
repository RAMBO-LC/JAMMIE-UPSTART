"""Per-business answer libraries for the local demo."""
import re
import uuid

VENDORS = {"okghumo": "OkGhumo", "ridge": "Ridgeline Adventures"}
RIDGE = {"glide", "zip", "balloon"}

def owner(product):
    return "ridge" if product in RIDGE else "okghumo"

def owns_ticket(vendor, ticket):
    if vendor not in VENDORS:
        return False
    if ticket["product"]:
        return owner(ticket["product"]) == vendor
    return ticket["context"].startswith(VENDORS[vendor] + " · ")

def initialize(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS answers(id TEXT PRIMARY KEY, vendor TEXT, product TEXT, question TEXT, variants TEXT, answer TEXT, active INTEGER DEFAULT 1);
        CREATE TABLE IF NOT EXISTS asked(vendor TEXT, product TEXT, question TEXT, hits INTEGER DEFAULT 1, PRIMARY KEY(vendor,product,question));
        CREATE TABLE IF NOT EXISTS bot_profiles(vendor TEXT PRIMARY KEY, name TEXT NOT NULL, greeting TEXT NOT NULL);
    """)
    if "answered_hits" not in {c["name"] for c in db.execute("PRAGMA table_info(asked)")}:
        db.execute("ALTER TABLE asked ADD COLUMN answered_hits INTEGER DEFAULT 0")
        db.execute("ALTER TABLE asked ADD COLUMN missed_hits INTEGER DEFAULT 0")
    for vendor, name in VENDORS.items():
        db.execute("INSERT OR IGNORE INTO bot_profiles VALUES(?,?,?)",(vendor, name+" guide", "Hi from "+name+"! How can I help plan your adventure?"))
    for vendor, answer in [("okghumo","Packed snacks are available at our basecamp. A full meal is not included."),("ridge","Please bring your own food. Our activity sites do not serve meals.")]:
        db.execute("INSERT OR IGNORE INTO answers VALUES(?,?,?,?,?,?,1)",(vendor+"-food",vendor,"","Will food be available?","Do you serve food?\nCan I get food there?\nAre meals available?",answer))

def normalized(text):
    words=re.findall(r"\w+",text.casefold())
    filler=set("a an the will is are be you do there any can i get please at your site".split())
    aliases={"meals":"food","meal":"food","served":"available","serve":"available","provide":"available","provided":"available"}
    return tuple(sorted(aliases.get(w,w) for w in words if w not in filler))

def matches(row, question):
    target=normalized(question)
    return bool(target) and any(normalized(q)==target for q in [row["question"],*row["variants"].splitlines()])

def published_match(rows, scope, question):
    candidates = [r for r in rows if r["active"] and r["product"] in ("",scope) and matches(r,question)]
    chosen = [r for r in candidates if r["product"] == scope] or candidates
    return chosen[0] if len(chosen) == 1 else None

def profiles(db):
    return {r["vendor"]:dict(r) for r in db.execute("SELECT * FROM bot_profiles")}

def handle(db,data,products,clean):
    vendor=data.get("vendor")
    if vendor not in VENDORS: raise ValueError("Select a business.")
    scope=data.get("product","")
    if scope and (scope not in products or owner(scope)!=vendor): raise ValueError("Select an experience offered by this business.")
    rows=[dict(r) for r in db.execute("SELECT * FROM answers WHERE vendor=? ORDER BY rowid DESC",(vendor,))]
    action=data["action"]
    if action == "vendor-profile":
        db.execute("UPDATE bot_profiles SET name=?,greeting=? WHERE vendor=?",
                   (clean(data.get("name"),48),clean(data.get("greeting"),180),vendor))
        return {"ok":True}
    if action=="vendor-desk":
        asked=[dict(r) for r in db.execute("SELECT * FROM asked WHERE vendor=? ORDER BY hits DESC,rowid DESC",(vendor,))]
        for item in asked:
            match = published_match(rows,item["product"],item["question"])
            item["answer_id"] = match["id"] if match else None
        tickets=[dict(r) for r in db.execute("SELECT * FROM tickets WHERE status='Open' OR hold=1 ORDER BY rowid DESC") if owns_ticket(vendor,r)]
        return dict(profile=profiles(db)[vendor],answers=rows,asked=asked,tickets=tickets,products=[p for p in products.values() if owner(p["id"])==vendor])
    question=clean(data.get("question"))
    if action=="vendor-answer":
        match = published_match(rows,scope,question)
        db.execute("""INSERT INTO asked(vendor,product,question,answered_hits,missed_hits) VALUES(?,?,?,?,?)
            ON CONFLICT(vendor,product,question) DO UPDATE SET hits=hits+1,
            answered_hits=answered_hits+excluded.answered_hits,missed_hits=missed_hits+excluded.missed_hits""",
            (vendor,scope,question,int(bool(match)),int(not match)))
        return {"answer":match["answer"] if match else None}
    answer=clean(data.get("answer"))
    variants=data.get("variants","")
    if not isinstance(variants,str) or len(variants)>800: raise ValueError("Shorten the alternative wordings.")
    key=data.get("id") or str(uuid.uuid4())
    active=int(data.get("active") is True)
    if active and any(r["active"] and r["id"]!=key and r["product"]==scope and any(matches(r,q) for q in [question,*variants.splitlines()]) for r in rows):
        raise ValueError("An active answer already uses this wording for this scope. Edit that answer instead.")
    if data.get("id") and not any(r["id"]==key for r in rows): raise ValueError("Answer no longer available.")
    db.execute("INSERT INTO answers VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET product=excluded.product,question=excluded.question,variants=excluded.variants,answer=excluded.answer,active=excluded.active WHERE answers.vendor=excluded.vendor",(key,vendor,scope,question,variants,answer,active))
    return {"ok":True}
