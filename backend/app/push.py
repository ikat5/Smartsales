"""News on a closed phone, through Firebase Cloud Messaging. Off without FIREBASE_KEY.

Nothing is queued: after every saved change, `sweep` reads the news (app.news) that is newer than the last one sent to each phone. A message
that Firebase does not take is not sent again; the bell in the app still shows it."""
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Lock

import jwt
import requests
from fastapi import Request
from sqlalchemy import text

from app.config import get_settings
from app.db import get_engine
from app.news import SQL

log = logging.getLogger(__name__)
MOST = 5  # messages to one phone at once
OWN_ID = {"shop": "u.shop_id", "dealer": "u.dealer_id", "sr": "u.salesman_id"}
# (Bangla, English); the same words as `nw_…` in frontend/src/lib/i18n.ts, a test compares them
WORDS = {
    "order_placed": ("ডিলার অর্ডার নিয়েছেন", "The dealer accepted the order"),
    "order_cancelled": ("ডিলার অর্ডার নেননি", "The dealer refused the order"),
    "order_moved": ("ডেলিভারির দিন বদলেছে", "The delivery day changed"),
    "order_delivered": ("মাল পৌঁছে গেছে", "The goods were delivered"),
    "order_part_delivered": ("কিছু মাল পৌঁছেছে", "A part of the goods was delivered"),
    "order_failed": ("ডেলিভারি হয়নি", "The delivery did not work out"),
    "order_rest_closed": ("বাকি মাল আর আসবে না", "The missing goods will not come"),
    "return_approved": ("ডিলার মাল ফেরত নিচ্ছেন", "The dealer takes the goods back"),
    "return_rejected": ("ডিলার মাল ফেরত নিচ্ছেন না", "The dealer does not take the goods back"),
    "payment_accepted": ("ডিলার আপনার টাকা পেয়েছেন", "The dealer found your payment"),
    "payment_refused": ("ডিলার আপনার টাকা পাননি", "The dealer did not find your payment"),
    "dispute_accepted": ("ডিলার হিসাব ঠিক করেছেন", "The dealer corrected the account"),
    "dispute_refused": ("ডিলার বলছেন হিসাব ঠিক আছে", "The dealer says the account is right"),
    "new_order": ("নতুন অর্ডার, উত্তর দিন", "New order to answer"),
    "shop_order": ("একটি দোকান অর্ডার দিয়েছে", "A shop sent an order"),
    "order_by_salesman": ("সেলসম্যান আপনার জন্য অর্ডার লিখেছেন", "The salesman wrote an order for you"),
    "shop_cancelled": ("একটি দোকান অর্ডার বাতিল করেছে", "A shop took its order back"),
    "failed_delivery": ("একটি ডেলিভারি হয়নি", "A delivery did not work out"),
    "shop_payment": ("একটি দোকান বলছে টাকা দিয়েছে", "A shop says that it paid"),
    "shop_dispute": ("একটি দোকান বলছে হিসাবে ভুল আছে", "A shop says an entry is wrong"),
    "hand_over": ("সেলসম্যান হিসাব জমা দিয়েছেন", "A salesman hands over"),
    "problem": ("সেলসম্যানের সমস্যা হয়েছে", "A salesman has a problem"),
    "missed_twice": ("একটি দোকান ২ দিন ধরে বাকি", "A shop has waited 2 days"),
    "missed_ask": ("বাদ পড়া দোকান, উত্তর দিন", "Missed shops need your answer"),
    "missed_auto": ("উত্তর না পাওয়ায় দোকানটি পরের দিনে গেছে", "No answer came, so the shop moved to a later day"),
    "hand_over_accepted": ("ডিলার আপনার জমা মেনে নিয়েছেন", "The dealer accepted your hand-over"),
    "em_pause": ("ডিলার আপনার রুট থামিয়েছেন", "The dealer paused your route"),
    "em_resume": ("আপনার রুট আবার চালু", "Your route goes on"),
    "em_assist": ("ডিলার সাহায্যের ব্যবস্থা করেছেন", "The dealer arranged help"),
    "em_reassign": ("ডিলার আপনার বাকি দোকান অন্যজনকে দিয়েছেন", "The dealer gave your remaining shops to another salesman"),
    "em_resolve": ("ডিলার জরুরি রিপোর্ট বন্ধ করেছেন", "The dealer closed your emergency"),
    "em_shops": ("আপনি অন্য সেলসম্যানের দোকান পেয়েছেন", "You got the shops of another salesman"),
    "em_transfer": ("মাল বা টাকা বুঝে নিন", "Count the goods or cash you were given"),
    "em_transfer_confirmed": ("মাল বা টাকা বুঝে নেওয়া হয়েছে", "The goods or cash were counted and taken"),
    "em_transfer_refused": ("মাল বা টাকার হিসাব মেলেনি", "The goods or cash did not match"),
    "plan": ("ডিলার আপনার প্ল্যান সেভ করেছেন", "The dealer saved your plan"),
}


def message(token: str, lang: str, kind: str, subject: str | None, note: str | None) -> dict:
    title = WORDS[kind][lang == "en"] if kind in WORDS else "Salesgate"
    return {"token": token, "notification": {"title": title, "body": " · ".join(x for x in (subject, note) if x)}, "data": {"news": kind},
            "android": {"priority": "HIGH", "ttl": "86400s", "notification": {"channel_id": "news"}}}


_token = {"value": "", "until": 0.0}


def _access(key: dict) -> str:
    """Google's pass for this server, valid for an hour."""
    if time.time() > _token["until"]:
        at = int(time.time())
        claim = jwt.encode({"iss": key["client_email"], "scope": "https://www.googleapis.com/auth/firebase.messaging", "aud": key["token_uri"], "iat": at, "exp": at + 3600},
                           key["private_key"], algorithm="RS256")
        r = requests.post(key["token_uri"], data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": claim}, timeout=15)
        r.raise_for_status()
        _token.update(value=r.json()["access_token"], until=at + 3000)
    return _token["value"]


def send(key: dict, msg: dict) -> bool:
    """False: the app is no longer on this phone."""
    r = requests.post(f"https://fcm.googleapis.com/v1/projects/{key['project_id']}/messages:send", json={"message": msg},
                      headers={"Authorization": f"Bearer {_access(key)}"}, timeout=15)
    if r.status_code == 404:
        return False
    r.raise_for_status()
    return True


def due(conn) -> list[dict]:
    """What to send now, oldest first; it counts as sent from here on."""
    found = []
    conn.execute(text("select pg_advisory_xact_lock(hashtext('push'))"))  # two servers must not send the same news
    for role, own in OWN_ID.items():
        news = SQL[role].replace(":c", "d.company_id").replace(":me", own)
        found += conn.execute(text(f"""select d.id, d.token, d.lang, n.* from push_devices d join users u on u.id = d.user_id and u.role = '{role}' cross join lateral
            (select * from ({news}) x where at > greatest(d.pushed_at, u.news_seen_at) order by at desc limit {MOST}) n order by n.at""")).mappings().all()
    newest = {r["id"]: r["at"] for r in found}  # sorted by time: the last one wins
    for i, at in newest.items():
        conn.execute(text("update push_devices set pushed_at = :a where id = :i"), {"a": at, "i": i})
    return [dict(r) for r in found]


def sweep() -> None:
    raw = get_settings().firebase_key
    if not raw:
        return
    try:
        key = json.loads(raw)
        with get_engine().begin() as conn:
            found = due(conn)
        for r in found:
            try:
                if not send(key, message(r["token"], r["lang"], r["kind"], r["subject"], r["note"])):
                    with get_engine().begin() as conn:
                        conn.execute(text("delete from push_devices where id = :i"), {"i": r["id"]})
            except requests.RequestException as e:
                log.warning("push message not sent: %s", e)
    except Exception:  # its own thread: nobody else would report it
        log.exception("push messages failed")


_pool = ThreadPoolExecutor(1, thread_name_prefix="push")
_lock = Lock()
_waiting = False


def _run() -> None:
    global _waiting
    with _lock:
        _waiting = False  # a change saved from now on needs another round
    sweep()


async def after_change(request: Request, call_next):
    """Middleware: a saved change may be news for somebody. The answer does not wait for it."""
    global _waiting
    response = await call_next(request)
    if get_settings().firebase_key and request.method != "GET" and response.status_code < 400 and not request.url.path.endswith(("/ping", "/pings")):
        with _lock:
            start, _waiting = not _waiting, True
        if start:
            _pool.submit(_run)
    return response
