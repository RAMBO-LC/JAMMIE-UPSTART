"""Run under a supervisor against the gateway database, with an approved utility template."""
import json
import os
import re
import sqlite3
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def run():
    database = os.environ["AIDEX_DB"]
    token = os.environ["WHATSAPP_ACCESS_TOKEN"]
    sender = os.environ["WHATSAPP_PHONE_NUMBER_ID"]
    version = os.environ["WHATSAPP_GRAPH_VERSION"]
    template = os.environ.get("WHATSAPP_RESOLUTION_TEMPLATE")
    language = os.environ.get("WHATSAPP_TEMPLATE_LANGUAGE", "en_US")
    if not sender.isdecimal() or not re.fullmatch(r"v\d+\.\d+", version):
        raise ValueError("Set a valid Graph API version and sender ID.")
    db = sqlite3.connect(database, timeout=10)
    db.row_factory = sqlite3.Row
    while True:
        with db:
            db.execute("BEGIN IMMEDIATE")
            job = db.execute("SELECT * FROM wa_jobs WHERE status='queued' ORDER BY rowid LIMIT 1").fetchone()
            if job:
                db.execute("UPDATE wa_jobs SET status='sending' WHERE ticket=?", (job["ticket"],))
        if not job:
            time.sleep(2)
            continue
        # Older databases have no enquiry column; those jobs are plain service-window replies.
        job = dict(job, enquiry=job["enquiry"] if "enquiry" in job.keys() else None)
        if job["service_until"] is not None and not job["enquiry"]:
            if job["service_until"] <= time.time():
                with db:
                    db.execute("UPDATE wa_jobs SET status='expired' WHERE ticket=?", (job["ticket"],))
                continue
            body = {"messaging_product":"whatsapp", "biz_opaque_callback_data":job["ticket"],
                    "to":job["recipient"], "type":"text", "text":{"body":job["reply"]}}
        elif not template or not job["enquiry"]:
            with db:
                db.execute("UPDATE wa_jobs SET status='review' WHERE ticket=?", (job["ticket"],))
            continue
        else:
            components = [
                {"type":"body", "parameters":[{"type":"text", "text":job["business"]}]},
                {"type":"button", "sub_type":"url", "index":"0",
                 "parameters":[{"type":"text", "text":job["enquiry"]}]},
            ]
            body = {"messaging_product":"whatsapp", "biz_opaque_callback_data":job["ticket"],
                    "to":job["recipient"], "type":"template", "template":{
                        "name":template, "language":{"code":language}, "components":components}}
        req = Request(f"https://graph.facebook.com/{version}/{sender}/messages",
                      data=json.dumps(body).encode(),headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
        message_id = None
        try:
            with urlopen(req,timeout=20) as response:
                message_id=json.load(response)["messages"][0]["id"]
            status="accepted"
        except HTTPError as exc:
            status="rejected" if 400<=exc.code<500 else "review"
        except (OSError, ValueError, KeyError, IndexError, TypeError):
            status="review"
        with db:
            db.execute("UPDATE wa_jobs SET status=?,provider_id=? WHERE ticket=? AND status='sending'",(status,message_id,job["ticket"]))


if __name__ == "__main__":
    run()
