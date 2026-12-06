"""Per-business answer libraries for the local demo."""
from datetime import datetime, timezone, timedelta
import re
import json
import uuid
import vendor_assistant

VENDORS = {"okghumo": "OkGhumo", "ridge": "Ridgeline Adventures", "splash":"Splash Bungy (mock)", "rocks":"River Rocks Adventure (mock)", "why-fly":"Why Not Fly (mock)"}
MOCK_OWNERS = {"splash-jump":"splash", "rocks-raft":"rocks", "rocks-camp":"rocks","wnf-flight":"why-fly"}
PRIMARY = {"okghumo":"raft","ridge":"ridge-jump","splash":"splash-jump","rocks":"rocks-raft","why-fly":"wnf-flight"}
RIDGE = {"ridge-jump", "glide", "zip", "balloon", "landour-trek", "nakki-birds", "nahargarh-ride", "shivpuri-raft"}

CHANNELS = ("WhatsApp", "Telegram")
REVIEW_PATTERN = r"\b(?:medical|surgery|epilepsy|diabet\w*|doctor|disabilit\w*|injur\w*|pregnan\w*|asthma|allerg\w*|heart condition|safe for|wheelchair|disput\w*|charged twice|chargeback|overcharged|change my booking|move my booking|refund\w*|exception\w*|waiver\w*|reschedule\w*|cancel (?:my|our)|speak to|call me|human agent)\b"

def question_ideas(products, scope, rows, asked):
    name = products[scope]["name"] if scope else "this experience"
    prompts = [f"What should I bring for {name}?", "Are lockers available?",
               "Where can my group change clothes?", "How early should we arrive?",
               "What should a guest do if they are running late?"]
    related = [
        (r"pickup|parking|transport", "How can guests reach the meeting point without a car?"),
        (r"food|meal|snack", "Should guests bring their own drinking water?"),
        (r"photo|camera|video", "How do guests collect photos after the activity?"),
        (r"clothes|shoe|wear", "What footwear should guests bring?"),
    ]
    demand = " ".join(q["question"].lower() for q in asked if q["product"] in ("",scope) and not q["individual"])
    prompts = [prompt for pattern,prompt in related if re.search(pattern,demand)] + prompts
    return [q for q in prompts if not any(r["product"] in ("",scope) and matches(r,q) for r in rows)]

def queue_reply(db,ref,vendor,visitor,channel,reply):
    if channel in CHANNELS and reply:
        db.execute("""INSERT OR IGNORE INTO reply_outbox(ticket,vendor,visitor,channel,reply)
                   SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM reply_routes WHERE vendor=? AND channel=?)""",
                   (ref,vendor,visitor,channel,reply,vendor,channel))

def vendors(db):
    return dict(VENDORS, **{r["id"]: r["name"] for r in db.execute("SELECT id,name FROM businesses")})


def owner(product, db=None):
    if product in MOCK_OWNERS:
        return MOCK_OWNERS[product]
    if db is not None:
        service = db.execute("SELECT vendor FROM vendor_services WHERE id=?", (product,)).fetchone()
        if service: return service["vendor"]
        row = db.execute("SELECT vendor FROM business_listings WHERE id=?", (product,)).fetchone()
        if row: return row["vendor"]
    return "ridge" if product in RIDGE else "okghumo"

def owns_ticket(vendor, ticket, db):
    if vendor not in vendors(db):
        return False
    if ticket["product"]:
        return owner(ticket["product"], db) == vendor
    return ticket["context"].startswith(vendors(db)[vendor] + " · ")

def initialize(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS vendor_memory(visitor TEXT, vendor TEXT, guests INTEGER, weight REAL, PRIMARY KEY(visitor,vendor));
        CREATE TABLE IF NOT EXISTS answers(id TEXT PRIMARY KEY, vendor TEXT, product TEXT, question TEXT, variants TEXT, answer TEXT, active INTEGER DEFAULT 1);
        CREATE TABLE IF NOT EXISTS asked(vendor TEXT, product TEXT, question TEXT, hits INTEGER DEFAULT 1, PRIMARY KEY(vendor,product,question));
        CREATE TABLE IF NOT EXISTS desk_settings(vendor TEXT PRIMARY KEY, library_enabled INTEGER DEFAULT 1, handoff_owner TEXT DEFAULT 'Operator desk');
        CREATE TABLE IF NOT EXISTS activity_rules(product TEXT PRIMARY KEY, age INTEGER, meeting TEXT);
        CREATE TABLE IF NOT EXISTS chat_turns(id TEXT PRIMARY KEY, vendor TEXT NOT NULL, product TEXT NOT NULL, visitor TEXT NOT NULL, outcome TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS turn_details(turn_id TEXT PRIMARY KEY, question TEXT, reply TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS reply_routes(vendor TEXT, channel TEXT, PRIMARY KEY(vendor, channel));
        CREATE TABLE IF NOT EXISTS reply_outbox(ticket TEXT, vendor TEXT, visitor TEXT, channel TEXT, reply TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(ticket,channel,reply));
        CREATE TABLE IF NOT EXISTS exchanges(id INTEGER PRIMARY KEY, vendor TEXT, product TEXT, visitor TEXT, question TEXT, answer TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS bot_profiles(vendor TEXT PRIMARY KEY, name TEXT NOT NULL, greeting TEXT NOT NULL);
    """)
    db.executescript("""
        CREATE TABLE IF NOT EXISTS wa_recipients(ticket TEXT PRIMARY KEY, recipient TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS wa_jobs(ticket TEXT PRIMARY KEY, recipient TEXT NOT NULL, business TEXT NOT NULL, context TEXT NOT NULL, question TEXT NOT NULL, reply TEXT NOT NULL, status TEXT DEFAULT 'queued', provider_id TEXT);
    """)
    db.execute("CREATE TABLE IF NOT EXISTS wa_inbound(message_id TEXT PRIMARY KEY)")
    if "preference" not in {r["name"] for r in db.execute("PRAGMA table_info(vendor_memory)")}:
        db.execute("ALTER TABLE vendor_memory ADD COLUMN preference TEXT DEFAULT ''")
    if "slot" not in {r["name"] for r in db.execute("PRAGMA table_info(vendor_memory)")}:
        db.execute("ALTER TABLE vendor_memory ADD COLUMN slot TEXT")
    columns = {row["name"] for row in db.execute("PRAGMA table_info(vendor_memory)")}
    for column in ("product", "day"):
        if column not in columns:
            db.execute(f"ALTER TABLE vendor_memory ADD COLUMN {column} TEXT")
    # Associate older memory with its last recorded enquiry where possible.
    db.execute("""UPDATE vendor_memory SET product=COALESCE(NULLIF(substr(slot,1,instr(slot,'/')-1),''),
        (SELECT product FROM exchanges e WHERE e.vendor=vendor_memory.vendor AND e.visitor=vendor_memory.visitor
         AND e.product!='' ORDER BY id DESC LIMIT 1),'') WHERE product IS NULL""")
    for table in ("wa_jobs", "wa_recipients"):
        if "service_until" not in {r["name"] for r in db.execute(f"PRAGMA table_info({table})")}:
            db.execute(f"ALTER TABLE {table} ADD COLUMN service_until INTEGER")
    if "due_at" not in {r["name"] for r in db.execute("PRAGMA table_info(tickets)")}:
        db.execute("ALTER TABLE tickets ADD COLUMN due_at TEXT")
    if "kind" not in {r["name"] for r in db.execute("PRAGMA table_info(answers)")}:
        db.execute("ALTER TABLE answers ADD COLUMN kind TEXT NOT NULL DEFAULT 'query'")
    if "suggestions" not in {r["name"] for r in db.execute("PRAGMA table_info(desk_settings)")}:
        db.execute("ALTER TABLE desk_settings ADD COLUMN suggestions INTEGER NOT NULL DEFAULT 1")
    for column, default in [("channel","My trips"), ("reason","Operator review")]:
        if column not in {r["name"] for r in db.execute("PRAGMA table_info(tickets)")}:
            db.execute(f"ALTER TABLE tickets ADD COLUMN {column} TEXT DEFAULT '{default}'")
    if "handoff_reply" not in {c["name"] for c in db.execute("PRAGMA table_info(exchanges)")}:
        db.execute("ALTER TABLE exchanges ADD COLUMN handoff_reply TEXT")
    if "query_ref" not in {c["name"] for c in db.execute("PRAGMA table_info(tickets)")}:
        db.execute("ALTER TABLE tickets ADD COLUMN query_ref TEXT")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS ticket_query ON tickets(visitor,query_ref) WHERE query_ref IS NOT NULL")
    if "answered_hits" not in {c["name"] for c in db.execute("PRAGMA table_info(asked)")}:
        db.execute("ALTER TABLE asked ADD COLUMN answered_hits INTEGER DEFAULT 0")
        db.execute("ALTER TABLE asked ADD COLUMN missed_hits INTEGER DEFAULT 0")
    if "theme" not in {r["name"] for r in db.execute("PRAGMA table_info(bot_profiles)")}:
        db.execute("ALTER TABLE bot_profiles ADD COLUMN theme TEXT DEFAULT 'river'")
        db.execute("ALTER TABLE bot_profiles ADD COLUMN avatar TEXT DEFAULT 'paddle'")
        db.execute("UPDATE bot_profiles SET theme='forest',avatar='peak' WHERE vendor='ridge'")
    for vendor, name in VENDORS.items():
        db.execute("INSERT OR IGNORE INTO desk_settings(vendor) VALUES(?)",(vendor,))
        db.execute("INSERT OR IGNORE INTO bot_profiles(vendor,name,greeting,theme,avatar) VALUES(?,?,?,?,?)",(vendor, name+" guide", "Hi from "+name+"! How can I help plan your adventure?", "forest" if vendor=="ridge" else "river", "peak" if vendor=="ridge" else "paddle"))
    for vendor, answer in [("okghumo","Packed snacks are available at our basecamp. A full meal is not included."),("ridge","Please bring your own food. Our activity sites do not serve meals.")]:
        db.execute("INSERT OR IGNORE INTO answers(id,vendor,product,question,variants,answer,active) VALUES(?,?,?,?,?,?,1)",(vendor+"-food",vendor,"","Will food be available?","Do you serve food?\nCan I get food there?\nAre meals available?",answer))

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

def enquiry_context(db, data, products):
    scope = data.get("product", "")
    if scope and scope not in products:
        raise ValueError("Choose this operator’s experience.")
    row = db.execute("SELECT * FROM vendor_memory WHERE visitor=? AND vendor=?",
                     (data["visitor"],data["vendor"])).fetchone()
    memory = dict(row) if row else {}
    text = data["question"].strip().casefold().rstrip("?.! ")
    choice = re.fullmatch(r"(?:(?:switch|change) to |i want |let.s do )?([a-z ]+?)(?: only| instead)?", text)
    # A traveller can explicitly narrow a mixed-history question to one activity.
    current = re.search(r"this enquiry is only for ([a-z ]+?)(?:[.?!,]|$)", text)
    activity = current[1] if current else choice[1] if choice else ""
    matches = [key for key,p in products.items() if activity in (p["category"].casefold(), p["name"].casefold())]
    selected = len(matches) == 1
    if selected:
        scope = matches[0]
    elif not scope and ("product" not in data or text.startswith(("and for ", "what about ", "tomorrow", "same slot"))):
        scope = memory.get("product") or ""
    changed = bool(scope and memory.get("product") and scope != memory["product"])
    return dict(data, product=scope, activity_request=selected and not current, new_activity=changed,
                slot="" if selected else data.get("slot",""), trip="" if changed else data.get("trip",""),
                context_memory={} if changed else memory)


def evidence(db,data,products,clean):
    question=clean(data.get("question"))
    vendor=data.get("vendor")
    all_vendors = vendors(db)
    if vendor not in all_vendors: raise ValueError("Select a business.")
    scope=data.get("product","")
    matches_for_scope=[dict(r) for r in db.execute("SELECT * FROM answers WHERE vendor=? AND active=1 AND product IN ('',?)",(vendor,scope)) if matches(r,question)]
    specific=[r for r in matches_for_scope if r["product"]==scope] or matches_for_scope
    enabled=db.execute("SELECT library_enabled FROM desk_settings WHERE vendor=?",(vendor,)).fetchone()[0]
    if len(specific)>1:
        return vendor_assistant.decision("other","Conflicting catalogue and published answer"),{},{}
    if re.search(REVIEW_PATTERN,question,re.I):
        data=dict(data,operator_review=True)
    return vendor_assistant.evaluate(db,data,products,all_vendors,lambda item: owner(item, db),specific[0] if len(specific)==1 else None,enabled)


def handle(db,data,products,clean,candidate=None,model_attempted=False):
    vendor=data.get("vendor")
    if vendor not in vendors(db): raise ValueError("Select a business.")
    scope=data.get("product","")
    if scope and (scope not in products or owner(scope, db)!=vendor): raise ValueError("Select an experience offered by this business.")
    rows=[dict(r) for r in db.execute("SELECT * FROM answers WHERE vendor=? ORDER BY rowid DESC",(vendor,))]
    action=data["action"]
    settings=dict(db.execute("SELECT * FROM desk_settings WHERE vendor=?", (vendor,)).fetchone())
    if action == "vendor-listing":
        listing = db.execute("SELECT details FROM business_listings WHERE id=? AND vendor=?", (scope, vendor)).fetchone()
        if not listing:
            raise ValueError("Select your registered business listing.")
        price = data.get("price")
        if type(price) is not int or not 0 <= price <= 1000000:
            raise ValueError("Enter a price between 0 and 1000000 INR.")
        details = json.loads(listing["details"])
        for key, limit in [("name", 100), ("city", 80), ("duration", 60), ("description", 500)]:
            details[key] = clean(data.get(key), limit)
        details["price"] = price
        db.execute("UPDATE business_listings SET details=? WHERE id=? AND vendor=?", (json.dumps(details), scope, vendor))
        return {"ok":True}
    if action == "vendor-turn":
        outcome=data.get("outcome")
        if outcome not in ("contact","answered","pending"):
            raise ValueError("Unknown chat outcome.")
        inserted = db.execute("INSERT INTO chat_turns VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
                   (clean(data.get("id"),60),vendor,scope,data["visitor"],outcome))
        if inserted.rowcount and outcome != "contact" and data.get("question"):
            db.execute("INSERT INTO turn_details(turn_id,question,reply) VALUES(?,?,?)",
                       (data["id"],clean(data["question"]),clean(data.get("reply"),6000)))
            if outcome == "answered":
                queue_reply(db,data["id"],vendor,data["visitor"],data.get("channel"),data.get("reply"))
        return {"ok":True}
    if action == "vendor-rules":
        age=data.get("age")
        if not scope or type(age) is not int or not 1 <= age <= 110:
            raise ValueError("Select an experience and enter an age between 1 and 110.")
        db.execute("INSERT OR REPLACE INTO activity_rules VALUES(?,?,?)",(scope,age,clean(data.get("meeting"),120)))
        return {"ok":True}
    if action == "vendor-switch":
        key, enabled, previous = data.get("key"), data.get("enabled"), data.get("previous")
        if type(enabled) is not bool or type(previous) is not bool:
            raise ValueError("Invalid switch state.")
        if key in CHANNELS:
            current = bool(db.execute("SELECT 1 FROM reply_routes WHERE vendor=? AND channel=?", (vendor,key)).fetchone())
        elif key in ("library_enabled","suggestions"):
            current = bool(settings[key])
        else:
            raise ValueError("Unknown workspace switch.")
        if current == enabled:
            return {"ok":True}
        if current != previous:
            raise ValueError("This setting changed. Refresh before updating it.")
        if key in CHANNELS:
            if enabled:
                db.execute("INSERT INTO reply_routes VALUES(?,?)",(vendor,key))
            else:
                db.execute("DELETE FROM reply_routes WHERE vendor=? AND channel=?",(vendor,key))
        else:
            db.execute(f"UPDATE desk_settings SET {key}=? WHERE vendor=?", (enabled,vendor))
        return {"ok":True}
    if action == "vendor-channel":
        if type(data.get("enabled")) is not bool: raise ValueError("Choose a channel state.")
        if "channels" in data:
            channels = data["channels"]
            if not isinstance(channels,list) or any(ch not in CHANNELS for ch in channels):
                raise ValueError("Choose a supported reply channel.")
            db.execute("DELETE FROM reply_routes WHERE vendor=?", (vendor,))
            db.executemany("INSERT INTO reply_routes VALUES(?,?)", [(vendor,ch) for ch in set(channels)])
        db.execute("UPDATE desk_settings SET library_enabled=? WHERE vendor=?", (data["enabled"],vendor))
        return {"ok":True}
    if action == "vendor-routing":
        db.execute("UPDATE desk_settings SET handoff_owner=? WHERE vendor=?", (clean(data.get("owner"),60),vendor))
        return {"ok":True}
    if action == "vendor-profile" and "theme" in data:
        if data["theme"] not in ("river","forest","sunset") or data.get("avatar") not in ("paddle","peak","compass"):
            raise ValueError("Choose a listed theme and avatar.")
        db.execute("UPDATE bot_profiles SET name=?,theme=?,avatar=? WHERE vendor=?",(clean(data.get("name"),48),data["theme"],data["avatar"],vendor))
        return {"ok":True}
    if action == "vendor-profile":
        db.execute("UPDATE bot_profiles SET name=?,greeting=? WHERE vendor=?",
                   (clean(data.get("name"),48),clean(data.get("greeting"),180),vendor))
        return {"ok":True}
    if action=="vendor-desk":
        asked=[dict(r) for r in db.execute("SELECT * FROM asked WHERE vendor=? ORDER BY hits DESC,rowid DESC",(vendor,))]
        for item in asked:
            match = published_match(rows,item["product"],item["question"])
            item["individual"] = bool(re.search(REVIEW_PATTERN,item["question"],re.I)) or bool(db.execute(
                "SELECT 1 FROM tickets WHERE question=? AND product=? AND substr(context,1,length(?))=? AND reason LIKE 'Individual operator decision%' LIMIT 1",
                (item["question"],item["product"],vendors(db)[vendor]+" · ",vendors(db)[vendor]+" · ")).fetchone())
            item["answer_id"] = match["id"] if match and not item["individual"] else None
        tickets=[dict(r) for r in db.execute("SELECT * FROM tickets ORDER BY rowid DESC") if owns_ticket(vendor,r,db)]
        exchanges=[dict(r) for r in db.execute("SELECT * FROM exchanges WHERE vendor=? ORDER BY id DESC",(vendor,))]
        # Library counters include legacy enquiries that predate visitor-level exchanges.
        usage = dict(db.execute("""
            SELECT COUNT(*) AS customers FROM (
                SELECT visitor FROM exchanges WHERE vendor=?
                UNION SELECT visitor FROM chat_turns WHERE vendor=?
            )
        """,(vendor,vendor)).fetchone())
        built_in = db.execute("""
            SELECT COUNT(*) AS queries, COUNT(CASE WHEN outcome='answered' THEN 1 END) AS answered
            FROM chat_turns WHERE vendor=? AND outcome!='contact'
        """,(vendor,)).fetchone()
        usage["queries"] = sum(q["hits"] for q in asked) + built_in["queries"]
        usage["answered"] = sum(q["answered_hits"] or 0 for q in asked) + built_in["answered"]
        report = [dict(r) for r in db.execute("""
            SELECT 'library-' || id AS ref, visitor, product, question,
                   COALESCE(answer,handoff_reply) AS reply, created, answer IS NOT NULL AS solved
            FROM exchanges WHERE vendor=?
            UNION ALL
            SELECT t.id, t.visitor, t.product, d.question, d.reply, d.created, t.outcome='answered'
            FROM chat_turns t LEFT JOIN turn_details d ON d.turn_id=t.id
            WHERE t.vendor=? AND t.outcome!='contact'
            ORDER BY created DESC, ref DESC
        """,(vendor,vendor))]
        return dict(editable_listing=bool(db.execute("SELECT 1 FROM business_listings WHERE id=? AND vendor=?", (scope, vendor)).fetchone()), ideas=question_ideas(products,scope,rows,asked) if settings["suggestions"] else [], channels=[r[0] for r in db.execute("SELECT channel FROM reply_routes WHERE vendor=?",(vendor,))], outbox=[dict(r) for r in db.execute("SELECT o.*, j.status AS delivery_status FROM reply_outbox o LEFT JOIN wa_jobs j ON j.ticket=o.ticket AND o.channel='WhatsApp' WHERE o.vendor=? ORDER BY o.rowid DESC",(vendor,))], report=report,usage=usage,settings=settings,exchanges=exchanges,profile=profiles(db)[vendor],answers=rows,asked=asked,tickets=tickets,products=[p for p in products.values() if owner(p["id"], db)==vendor])
    if action=="vendor-publish":
        item=next((r for r in rows if r["id"]==data.get("id")),None)
        if not item or type(data.get("enabled")) is not bool:
            raise ValueError("Choose a saved answer from this business.")
        # Apply publication to the latest stored wording, including its conflict checks.
        scope=item["product"]
        data=dict(item,active=data["enabled"])
    question=clean(data.get("question"))
    if action=="vendor-answer":
        data=enquiry_context(db,data,products)
        scope=data["product"]
        baseline,facts,updates=evidence(db,data,products,clean)
        decision=vendor_assistant.validated(candidate,baseline,facts)
        reason = decision["reason"]
        handoff_note = ""
        for prefix in (vendor_assistant.REVIEW_PREFIX, vendor_assistant.MISSING_PREFIX):
            if reason.startswith(prefix):
                handoff_note = reason[len(prefix):]
                break
        restricted = decision["escalate"] and (reason.startswith(vendor_assistant.REVIEW_PREFIX) or reason in (
            "Operator review required", "Operator or cross-vendor review", "Conflicting catalogue and published answer"))
        if scope or updates:
            db.execute("INSERT OR IGNORE INTO vendor_memory(visitor,vendor) VALUES(?,?)",(data["visitor"],vendor))
            if data["new_activity"]:
                db.execute("""UPDATE vendor_memory SET guests=NULL,weight=NULL,slot=NULL,day=NULL,preference=''
                              WHERE visitor=? AND vendor=?""",(data["visitor"],vendor))
            values = {key:updates[key] for key in ("guests","weight","slot","day") if key in updates}
            if scope:
                values["product"]=scope
            if updates.get("clear_weight"):
                values["weight"]=None
            if values:
                assignments=", ".join(key+"=?" for key in values)
                db.execute(f"UPDATE vendor_memory SET {assignments} WHERE visitor=? AND vendor=?",
                           (*values.values(),data["visitor"],vendor))
        match=None if decision["escalate"] else {"answer":decision["answer"]}
        reply = None if match else f"I’ve sent your question to {settings['handoff_owner']} at {vendors(db)[vendor]}. The operator will follow up by the end of today (India time). You can track the enquiry in My trips."
        if reply and handoff_note:
            reply = handoff_note + " " + reply
        event=db.execute("INSERT INTO exchanges(vendor,product,visitor,question,answer,handoff_reply) VALUES(?,?,?,?,?,?)",
                         (vendor,scope,data["visitor"],question,match["answer"] if match else None,
                          reply))
        db.execute("""INSERT INTO asked(vendor,product,question,answered_hits,missed_hits) VALUES(?,?,?,?,?)
            ON CONFLICT(vendor,product,question) DO UPDATE SET hits=hits+1,
            answered_hits=answered_hits+excluded.answered_hits,missed_hits=missed_hits+excluded.missed_hits""",
            (vendor,scope,question,int(bool(match)),int(not match)))
        ref = "library-"+str(event.lastrowid)
        if match:
            queue_reply(db,ref,vendor,data["visitor"],data.get("channel"),match["answer"])
        else:
            reason = "No approved reply" if settings["library_enabled"] else "Automatic replies paused"
            if restricted:
                reason = "Individual operator decision"
            if handoff_note:
                reason += ". " + handoff_note
            channel = data.get("channel")
            if channel not in CHANNELS or not db.execute("SELECT 1 FROM reply_routes WHERE vendor=? AND channel=?", (vendor,channel)).fetchone():
                channel = "My trips"
            context = vendors(db)[vendor]+" · "+(clean(data["trip"],260) if data.get("trip") else "General enquiry")
            ticket_id=str(uuid.uuid4())
            db.execute("INSERT INTO tickets(id,visitor,product,question,context,query_ref,assignee,channel,reason,hold) VALUES(?,?,?,?,?,?,?,?,?,?)",
                       (ticket_id,data["visitor"],scope,question,context,ref,settings["handoff_owner"],channel,reason,int(bool(scope and restricted and not re.fullmatch(r"(call me|speak to (a |an )?(human|operator)|human agent)[.!? ]*",question,re.I)))))
            deadline=datetime.now(timezone(timedelta(hours=5,minutes=30))).replace(hour=23,minute=59,second=59,microsecond=0)
            db.execute("UPDATE tickets SET due_at=? WHERE id=?",(deadline.isoformat(),ticket_id))
            if channel=="WhatsApp" and data.get("_wa_recipient"):
                db.execute("INSERT INTO wa_recipients(ticket,recipient) VALUES(?,?)",(ticket_id,data["_wa_recipient"]))
                reply += " We’ll also send the resolution to your linked WhatsApp."
        return {"answer":match["answer"] if match else None,"reply":reply,"ref":ref,"decision":decision,"source":"rules" if decision is baseline else "model","fallback":bool(model_attempted and decision is baseline),"model":vendor_assistant.model_name() if decision is not baseline else None,"updates":updates,"product":scope,"new_activity":data["new_activity"]}

    answer=clean(data.get("answer"))
    variants=data.get("variants","")
    if not isinstance(variants,str) or len(variants)>800: raise ValueError("Shorten the alternative wordings.")
    key=data.get("id") or str(uuid.uuid4())
    active=int(data.get("active") is True)
    if active and any(r["active"] and r["id"]!=key and r["product"]==scope and any(matches(r,q) for q in [question,*variants.splitlines()]) for r in rows):
        raise ValueError("An active answer already uses this wording for this scope. Edit that answer instead.")
    if data.get("id") and not any(r["id"]==key for r in rows): raise ValueError("Answer no longer available.")
    kind = data.get("kind","query")
    if kind not in ("query","rule"):
        raise ValueError("Choose a custom query or business rule.")
    db.execute("INSERT INTO answers(id,vendor,product,question,variants,answer,active,kind) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET product=excluded.product,question=excluded.question,variants=excluded.variants,answer=excluded.answer,active=excluded.active WHERE answers.vendor=excluded.vendor",(key,vendor,scope,question,variants,answer,active,kind))
    return {"ok":True}
