# ruff: noqa: F811
"""Push messages: who gets what, once, and what happens when Firebase refuses. Firebase itself is faked."""
import json
import re

import pytest
import requests
from sqlalchemy import text

from app import push
from app.config import ROOT, get_settings
from tests.test_day_plan_api import D, _clock, cl, clock, send, w  # noqa: F401
from tests.test_distribution_flow import answer, shop_order, x  # noqa: F401

DEALER, SHOP = "dealer-" + "d" * 30, "shop-" + "s" * 30


@pytest.fixture
def phone(x, monkeypatch):
    """Phones of the dealer and the shop, and what was sent to them."""
    sent = []
    monkeypatch.setattr(get_settings(), "firebase_key", json.dumps({"project_id": "p"}))
    monkeypatch.setattr(push, "send", lambda key, m: sent.append(m) or True)
    monkeypatch.setattr(push._pool, "submit", lambda f: f())  # in the same thread
    for who, token in (("d1", DEALER), ("o", SHOP)):
        assert cl.post("/news/device", headers=x.h[who], json={"token": token, "lang": "en"}).status_code == 204
    clock(D, 12, 30)
    return sent


def test_an_order_and_its_answer_reach_the_right_phone_once(x, phone):
    o = shop_order(x, {x.p: 1})
    assert [(m["token"], m["notification"]["title"], m["data"]) for m in phone] == [(DEALER, "New order to answer", {"news": "new_order"})]
    assert o["order_no"] in phone[0]["notification"]["body"]
    push.sweep()
    assert len(phone) == 1  # not again
    clock(D, 12, 40)
    answer(x, o["id"])
    assert (phone[-1]["token"], phone[-1]["data"]["news"], len(phone)) == (SHOP, "order_placed", 2)


def test_a_phone_belongs_to_the_last_user_and_can_be_turned_off(x, phone):
    off = lambda who, t: cl.post("/news/device/off", headers=x.h[who], json={"token": t}).status_code  # noqa: E731
    assert off("o", DEALER) == 204  # someone else's phone: nothing happens
    assert cl.post("/news/device", headers=x.h["o"], json={"token": SHOP, "lang": "bn"}).status_code == 204
    with x.eng.connect() as c:
        assert c.execute(text("select token, lang from push_devices where company_id = :c order by 1"), {"c": x.cid}).all() == [(DEALER, "en"), (SHOP, "bn")]
    assert off("d1", DEALER) == 204
    shop_order(x, {x.p: 1})
    assert phone == []
    cl.post("/news/device", headers=x.h["d2"], json={"token": SHOP})
    with x.eng.connect() as c:
        assert c.execute(text("select count(*) from push_devices where token = :t"), {"t": SHOP}).scalar() == 1


def test_rules_of_the_endpoint(x):
    assert cl.post("/news/device", json={"token": SHOP}).status_code == 401
    assert cl.post("/news/device", headers=x.h["boss"], json={"token": SHOP}).status_code == 403
    assert cl.post("/news/device", headers=x.h["o"], json={"token": "short"}).status_code == 422


def test_a_removed_app_is_forgotten_and_a_failure_breaks_nothing(x, phone, monkeypatch):
    def down(key, m):
        raise requests.ConnectionError("no net")
    monkeypatch.setattr(push, "send", down)
    shop_order(x, {x.p: 1})
    monkeypatch.setattr(push, "send", lambda key, m: False)
    clock(D, 12, 40)
    shop_order(x, {x.p: 1})
    with x.eng.connect() as c:
        assert c.execute(text("select token from push_devices where company_id = :c"), {"c": x.cid}).scalars().all() == [SHOP]
    monkeypatch.setattr(get_settings(), "firebase_key", "not json")
    shop_order(x, {x.p: 1})  # logged, the order is saved


def test_the_request_to_firebase(monkeypatch):
    from cryptography.hazmat.primitives import serialization as ser
    from cryptography.hazmat.primitives.asymmetric import rsa
    pem = rsa.generate_private_key(65537, 2048).private_bytes(ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption()).decode()
    key = {"project_id": "p", "client_email": "a@b", "private_key": pem, "token_uri": "https://token"}
    calls, status = [], [200]

    class R:
        def __init__(self, code): self.status_code = code
        def json(self): return {"access_token": "T"}
        def raise_for_status(self):
            if self.status_code >= 400: raise requests.HTTPError(str(self.status_code))  # noqa: E701

    def post(url, **kw):
        calls.append((url, kw))
        return R(200 if url == "https://token" else status[0])
    monkeypatch.setattr(push.requests, "post", post)
    monkeypatch.setattr(push, "_token", {"value": "", "until": 0.0})
    assert push.send(key, {"token": "t"}) and push.send(key, {"token": "t"})
    assert [c[0] for c in calls] == ["https://token"] + ["https://fcm.googleapis.com/v1/projects/p/messages:send"] * 2  # one pass for both
    assert calls[1][1]["headers"] == {"Authorization": "Bearer T"}
    status[0] = 404
    assert push.send(key, {}) is False
    status[0] = 500
    with pytest.raises(requests.HTTPError):
        push.send(key, {})


def test_words_are_those_of_the_website():
    s = (ROOT / "frontend/src/lib/i18n.ts").read_text(encoding="utf-8")
    en, bn = (dict(re.findall(r'^  nw_(\w+): "(.*)",$', part, re.M)) for part in s.split("export const bn"))
    assert {k: v[::-1] for k, v in push.WORDS.items()} == {k: (en[k], bn[k]) for k in en}
    assert push.message("t", "bn", "unknown", None, None)["notification"] == {"title": "Salesgate", "body": ""}
