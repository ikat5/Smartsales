"""Shop sign-up rules without a database."""
import pytest

from app.ratelimit import Limit
from app.shops.rules import accepted_quantities, duplicate_signs, image_type, next_status, phone_tail, similar_name


@pytest.mark.parametrize("status,action,to", [
    ("pending", "assigned", "assigned"), ("assigned", "assigned", "assigned"), ("assigned", "visited", "visited"),
    ("visited", "approve", "approved"), ("visited", "revisit", "pending"), ("rejected", "resubmitted", "pending"),
    ("pending", "reject", "rejected"), ("assigned", "routed", "pending")])
def test_allowed_steps(status, action, to):
    assert next_status(status, action) == to


@pytest.mark.parametrize("status,action", [
    ("pending", "approve"), ("assigned", "approve"), ("approved", "reject"), ("rejected", "approve"), ("approved", "resubmitted"),
    ("visited", "visited"), ("visited", "assigned"), ("assigned", "resubmitted"), ("pending", "revisit"), ("visited", "routed")])
def test_forbidden_steps(status, action):
    with pytest.raises(ValueError):
        next_status(status, action)


@pytest.mark.parametrize("data,kind", [
    (b"\xff\xd8\xff\xe0x", "image/jpeg"), (b"\x89PNG\r\n\x1a\nx", "image/png"), (b"RIFF0000WEBPx", "image/webp"),
    (b"", None), (b"<svg onload=1>", None), (b"RIFF0000WAVE", None), (b"GIF89a", None)])
def test_image_type_is_read_from_the_content(data, kind):
    assert image_type(data) == kind


def test_names_and_phones():
    assert similar_name("Rahim Store", "rahim  store.") and similar_name("Rahim Store", "Rahim Storee") and similar_name("রহিম স্টোর", "রহিম স্টোর ২")
    assert not similar_name("Rahim Store", "Karim Pharmacy") and not similar_name("", "x") and not similar_name(None, None)
    assert phone_tail("01712-345678") == phone_tail("+8801712345678") == "1712345678"
    assert phone_tail(None) == phone_tail("123") == ""


@pytest.mark.parametrize("other,phone,m,signs", [
    ("Rahim Store", None, 50, ["near_similar_name"]), ("Rahim Store", None, 50.1, []), ("Other", "01712345678", None, ["same_phone"]),
    ("Rahim Store", "01712345678", 0, ["same_phone", "near_similar_name"]), ("Other", None, 0, [])])
def test_duplicate_signs(other, phone, m, signs):
    assert duplicate_signs("Rahim Store", "+8801712345678", other, phone, m, 50) == signs


def test_accepted_quantities():
    assert accepted_quantities({1: 5, 2: 3}, None) == {1: 5, 2: 3}
    assert accepted_quantities({1: 5, 2: 3}, {1: 0, 2: 3}) == {1: 0, 2: 3}
    for bad in ({1: 6}, {1: -1}, {9: 1}, {1: 0, 2: 0}):
        with pytest.raises(ValueError):
            accepted_quantities({1: 5, 2: 3}, bad)


def test_limit_counts_a_window_and_forgets():
    t = [0.0]
    lim = Limit(2, 10, clock=lambda: t[0])
    lim.add("a")
    lim.add("a")
    assert lim.full("a") and not lim.full("b")
    t[0] = 10.0
    assert not lim.full("a")
    lim.add("a")
    lim.clear("a")
    assert not lim._seen


def test_limit_does_not_grow_without_end(monkeypatch):
    monkeypatch.setattr(Limit, "MAX_KEYS", 3)
    lim = Limit(1, 10)
    for i in range(10):
        lim.add(str(i))
    assert len(lim._seen) == 3
