"""Rules of a shop's sign-up, without a database: status changes, duplicate signs, image types, order answers."""
import re
from difflib import SequenceMatcher

EDITABLE = ("pending", "rejected")   # the owner may correct the request and change photos
DECISIONS = ("approve", "reject", "revisit")
MAX_PHOTOS = 4
MAX_PHOTO_BYTES = 2_000_000

# action: (statuses it may start from, status it leads to, message when it is not allowed)
STEPS = {
    "resubmitted": (EDITABLE, "pending", "This request can no longer be changed."),
    "routed": (("pending", "assigned"), "pending", "Only a request that waits for its visit can move to another market."),
    "assigned": (("pending", "assigned"), "assigned", "A salesman can be sent only while the request waits for its visit."),
    "visited": (("assigned",), "visited", "This request has no open visit."),
    "approve": (("visited",), "approved", "A salesman must visit the shop before you approve it."),
    "claimed": (EDITABLE, "pending", "This request can no longer be changed."),
    "link": (("pending", "assigned", "visited"), "approved", "This request is already decided."),
    "reject": (("pending", "assigned", "visited"), "rejected", "This request is already decided."),
    "revisit": (("visited",), "pending", "There is no visit to repeat."),
}


def next_status(status: str, action: str) -> str:
    allowed, to, why = STEPS[action]
    if status not in allowed:
        raise ValueError(why)
    return to


def image_type(data: bytes) -> str | None:
    """The real type by content; a file name or header can lie."""
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def similar_name(a: str | None, b: str | None) -> bool:
    a, b = (re.sub(r"[\W_]+", "", (x or "").lower()) for x in (a, b))
    return bool(a and b) and (a in b or b in a or SequenceMatcher(None, a, b).ratio() >= 0.7)


def phone_tail(phone: str | None) -> str:
    """The 10 digits after +880, whatever way the number is written; empty when it is too short."""
    d = re.sub(r"\D", "", phone or "")
    return d[-10:] if len(d) >= 10 else ""


def duplicate_signs(name: str, phone: str, other_name: str | None, other_phone: str | None, distance_m: float | None,
                    radius_m: float) -> list[str]:
    signs = []
    if phone_tail(phone) and phone_tail(phone) == phone_tail(other_phone):
        signs.append("same_phone")
    if distance_m is not None and distance_m <= radius_m and similar_name(name, other_name):
        signs.append("near_similar_name")
    return signs


def accepted_quantities(ordered: dict[int, int], wanted: dict[int, int] | None) -> dict[int, int]:
    """Quantities the dealer supplies. A product that is not named keeps its quantity; 0 removes it."""
    out = dict(ordered)
    for pid, qty in (wanted or {}).items():
        if pid not in ordered:
            raise ValueError(f"Product {pid} is not in this order.")
        if not 0 <= qty <= ordered[pid]:
            raise ValueError(f"Product {pid}: give 0 to {ordered[pid]} pieces, not more than the shop ordered.")
        out[pid] = qty
    if not any(out.values()):
        raise ValueError("Nothing is left in the order. Reject it and give the reason.")
    return out
