"""Dealer stock (INV-002, INV-004 to INV-007): what lies in the dealer's store, with each salesman, and as damaged goods.

Every change is a move from one place to another. A place's stock is the sum of its moves. A dealer who never entered any
stock is not checked at all, so ordering and delivery work before the first count."""
from datetime import date, datetime, time, timedelta

from fastapi import HTTPException
from sqlalchemy import text

from app.clock import DHAKA
from app.pictures import PRODUCT
from app.trade import amounts

HOLDS = ("dealer", "sr", "damaged")  # places whose stock can never go below zero
# kind entered by the dealer: (from, to, needs a salesman)
MOVES = {"receive": ("company", "dealer", False), "issue": ("dealer", "sr", True), "take_back": ("sr", "dealer", True),
         "damage": ("dealer", "damaged", False), "lost": ("dealer", "lost", False), "write_off": ("damaged", "lost", False)}
SALES_DAYS = 14  # sales of these days tell how long the stock lasts
PLACE_SQL = """select product_id, place, salesman_id, sum(q) qty from (
        select product_id, dst place, case when dst = 'sr' then salesman_id end salesman_id, qty q from stock_moves where company_id = :c and dealer_id = :d
        union all select product_id, src, case when src = 'sr' then salesman_id end, -qty from stock_moves where company_id = :c and dealer_id = :d) x
    where place = any(:places) group by product_id, place, salesman_id"""


def days_left(on_hand: int, sold: int, days: int = SALES_DAYS) -> float | None:
    """How many days the stock lasts at the pace of the last `days` days; None without sales."""
    return None if sold <= 0 else round(max(on_hand, 0) / (sold / days), 1)


def lock(conn, dealer_id: int) -> None:
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"stock:{dealer_id}"})


def tracked(conn, cid, dealer_id: int | None) -> bool:
    return dealer_id is not None and bool(conn.execute(text("select 1 from stock_moves where company_id = :c and dealer_id = :d limit 1"),
                                                       {"c": cid, "d": dealer_id}).scalar())


def on_hand(conn, cid, dealer_id: int) -> dict[tuple[int, str, int | None], int]:
    """{(product, place, salesman or None): pieces}, places that hold goods only."""
    return {(r.product_id, r.place, r.salesman_id): int(r.qty)
            for r in conn.execute(text(PLACE_SQL), {"c": cid, "d": dealer_id, "places": list(HOLDS)}) if r.qty}


def reserved(conn, cid, dealer_id: int) -> dict[int, int]:
    """Pieces that accepted orders still wait for."""
    return dict(conn.execute(text("""select l.product_id, sum(l.qty - coalesce(l.delivered_qty, 0) - coalesce(b.back, 0))::int from orders o
        join order_lines l on l.order_id = o.id
        left join lateral (select sum((x->>'returned')::int) back from delivery_trips t, jsonb_array_elements(t.lines) x
                           where t.order_id = o.id and (x->>'product_id')::int = l.product_id) b on true
        left join routes r on r.id = o.route_id left join markets k on k.id = r.market_id
        where o.company_id = :c and coalesce(o.dealer_id, k.dealer_id) = :d and (o.status = 'placed' or o.rest_open) group by l.product_id"""),
                             {"c": cid, "d": dealer_id}).all())


def names(conn, cid, ids) -> dict[int, str]:
    return dict(conn.execute(text("select id, name from products where company_id = :c and id = any(:i)"), {"c": cid, "i": list(ids)}).all())


def move(conn, cid, dealer_id: int, kind: str, src: str, dst: str, lines: dict[int, int], at: datetime, user_id, role: str, tag: str,
         salesman_id: int | None = None, order_id: int | None = None, return_id: int | None = None, note: str | None = None,
         client_key: str | None = None) -> None:
    """Write the moves of one event. Goods cannot leave a place that does not have them. Call `lock` first."""
    lines = {p: q for p, q in lines.items() if q}
    if not lines:
        return
    if src in HOLDS:
        have, who = on_hand(conn, cid, dealer_id), salesman_id if src == "sr" else None
        short = {p: have.get((p, src, who), 0) for p, q in lines.items() if have.get((p, src, who), 0) < q}
        if short:
            n, where = names(conn, cid, short), {"dealer": "in the store", "sr": "with the salesman", "damaged": "among the damaged goods"}[src]
            raise HTTPException(409, "Not enough stock: " + ", ".join(f"{n.get(p, p)}: {h} {where}, {lines[p]} needed" for p, h in short.items())
                                + ". Correct the stock first, or enter less.")
    conn.execute(text("""insert into stock_moves (company_id, dealer_id, product_id, at, kind, src, dst, qty, salesman_id, order_id, return_id, note,
        client_key, entered_by, entered_role, source_tag) values (:c, :d, :p, :at, :k, :src, :dst, :q, :sr, :o, :r, :n, :key, :u, :role, :t)"""),
                 [dict(c=cid, d=dealer_id, p=p, at=at, k=kind, src=src, dst=dst, q=q, sr=salesman_id, o=order_id, r=return_id, n=note, key=client_key,
                       u=user_id, role=role, t=tag) for p, q in lines.items()])


def enter(conn, cid, dealer_id: int, kind: str, lines: dict[int, int], salesman_id: int | None, note: str | None, client_key: str, at: datetime,
          user_id, role: str, tag: str) -> None:
    """What the dealer writes down. `count` gives the pieces found in the store; the difference is booked."""
    lock(conn, dealer_id)
    if conn.execute(text("select 1 from stock_moves where company_id = :c and client_key = :k limit 1"), {"c": cid, "k": client_key}).scalar():
        return
    unknown = set(lines) - set(names(conn, cid, lines))
    if unknown:
        raise HTTPException(422, f"Unknown product {sorted(unknown)}: pick products from the list.")
    p = dict(at=at, user_id=user_id, role=role, tag=tag, note=note, client_key=client_key)
    if kind == "count":
        have = on_hand(conn, cid, dealer_id)
        diff = {i: q - have.get((i, "dealer", None), 0) for i, q in lines.items()}
        move(conn, cid, dealer_id, kind, "count", "dealer", {i: q for i, q in diff.items() if q > 0}, **p)
        move(conn, cid, dealer_id, kind, "dealer", "count", {i: -q for i, q in diff.items() if q < 0}, **p)
        return
    src, dst, needs = MOVES[kind]
    if not all(lines.values()):
        raise HTTPException(422, "Enter 1 or more pieces for each product.")
    if needs:
        if not conn.execute(text("select 1 from salesmen where id = :s and company_id = :c and dealer_id = :d"),
                            {"s": salesman_id, "c": cid, "d": dealer_id}).scalar():
            raise HTTPException(422, "Pick one of your salesmen.")
    elif salesman_id is not None:
        raise HTTPException(422, "This entry has no salesman.")
    move(conn, cid, dealer_id, kind, src, dst, lines, salesman_id=salesman_id, **p)


def sold_pieces(conn, cid, dealer_id: int, at: datetime) -> dict[int, int]:
    """Pieces delivered to shops in the last SALES_DAYS days."""
    return dict(conn.execute(text("""select product_id, sum(qty)::int from stock_moves where company_id = :c and dealer_id = :d and kind = 'deliver'
        and dst = 'shop' and at >= :since group by product_id"""), {"c": cid, "d": dealer_id, "since": at - timedelta(days=SALES_DAYS)}).all())


def view(conn, cid, dealer_id: int, at: datetime) -> dict:
    """Every product with a price or a stock. `free` = store and salesmen, less what accepted orders wait for."""
    have, wait = on_hand(conn, cid, dealer_id), reserved(conn, cid, dealer_id)
    sold = sold_pieces(conn, cid, dealer_id, at)
    since = datetime.combine(at.astimezone(DHAKA).date(), time.min, tzinfo=DHAKA)
    gone = dict(conn.execute(text("select product_id, sum(qty)::int from stock_moves where company_id = :c and dealer_id = :d and kind = 'deliver' and at >= :s group by 1"), {"c": cid, "d": dealer_id, "s": since}).all())
    out = []
    for r in conn.execute(text(f"""select p.id, p.name, p.case_size, p.ptr, {PRODUCT} picture from products p where p.company_id = :c and (p.ptr > 0 or p.id = any(:ids)) order by p.name, p.id"""),
                          {"c": cid, "ids": list({p for p, _, _ in have} | set(wait))}).mappings():
        i = r["id"]
        store, men = have.get((i, "dealer", None), 0), sum(q for (p, place, _), q in have.items() if p == i and place == "sr")
        free = store + men - wait.get(i, 0)
        left = days_left(store + men, sold.get(i, 0))
        out.append({"id": i, "name": r["name"], "picture": r["picture"], "case_size": r["case_size"], "store": store, "with_salesmen": men, "delivered_today": gone.get(i, 0),
                    "price": None if r["ptr"] is None else float(r["ptr"]), "store_amount": amounts.amount(store, r["ptr"]), "with_salesmen_amount": amounts.amount(men, r["ptr"]),
                    "damaged": have.get((i, "damaged", None), 0), "ordered": wait.get(i, 0), "free": free, "days_left": left,
                    "low": free < 0 or (left is not None and left < 3)})
    men = conn.execute(text("select id, coalesce(name, ext_id) as name from salesmen where company_id = :c and dealer_id = :d order by name, id"),
                       {"c": cid, "d": dealer_id}).mappings().all()
    n, price = {p["id"]: p["name"] for p in out}, {p["id"]: p["price"] for p in out}
    return {"tracked": tracked(conn, cid, dealer_id), "products": out,
            "salesmen": [{**m, "stock": sorted(({"product_id": p, "name": n[p], "qty": q, "price": price[p], "amount": amounts.amount(q, price[p])} for (p, place, s), q in have.items()
                                                if place == "sr" and s == m["id"]), key=lambda x: x["name"])} for m in men]}


FLOWS = {"received": "x.src = 'company'", "given": "x.dst = 'sr' and x.src = 'dealer'", "back": "x.src = 'sr' and x.dst = 'dealer'", "delivered": "x.dst = 'shop' and x.kind = 'deliver'",
         "returned": "x.kind = 'return'", "damaged": "x.dst = 'damaged'", "counted": "x.src = 'count' or x.dst = 'count'"}


def of_day(conn, cid, dealer_id: int, day: date) -> list[dict]:
    """The store on one day: opening, what came and went, closing. Worked out from the moves, so a past day always gives the same answer."""
    lo = datetime.combine(day, time.min, tzinfo=DHAKA)
    sums = ", ".join(f"coalesce(sum(x.qty) filter (where x.at >= :lo and ({w})), 0)::int {k}" for k, w in FLOWS.items())  # the names are ours
    rows = conn.execute(text(f"""select p.id product_id, p.name, p.ptr price, {PRODUCT} picture, {sums},
            coalesce(sum(case when x.dst = 'dealer' then x.qty when x.src = 'dealer' then -x.qty else 0 end) filter (where x.at < :lo), 0)::int opening,
            coalesce(sum(case when x.dst = 'dealer' then x.qty when x.src = 'dealer' then -x.qty else 0 end), 0)::int closing
        from stock_moves x join products p on p.id = x.product_id where x.company_id = :c and x.dealer_id = :d and x.at < :hi group by p.id order by p.name, p.id"""),
                        {"c": cid, "d": dealer_id, "lo": lo, "hi": lo + timedelta(days=1)}).mappings()
    return amounts.priced([dict(r) for r in rows], {}, "opening", "received", "given", "back", "delivered", "returned", "closing")


def history(conn, cid, dealer_id: int, product_id: int | None) -> list[dict]:
    return [dict(r) for r in conn.execute(text("""select v.id, v.at, v.kind, v.src, v.dst, v.qty, p.name product, coalesce(m.name, m.ext_id) as salesman,
        o.order_no, v.note, v.entered_role from stock_moves v join products p on p.id = v.product_id left join salesmen m on m.id = v.salesman_id
        left join orders o on o.id = v.order_id where v.company_id = :c and v.dealer_id = :d and (cast(:p as int) is null or v.product_id = :p)
        order by v.id desc limit 200"""), {"c": cid, "d": dealer_id, "p": product_id}).mappings()]


def free_now(conn, cid, dealer_id: int | None) -> dict[int, int] | None:
    """Pieces that no accepted order waits for; None when this dealer keeps no stock here."""
    if not tracked(conn, cid, dealer_id):
        return None
    out: dict[int, int] = {}
    for (p, place, _), q in on_hand(conn, cid, dealer_id).items():
        if place != "damaged":
            out[p] = out.get(p, 0) + q
    for p, q in reserved(conn, cid, dealer_id).items():
        out[p] = out.get(p, 0) - q
    return out


def check_free(conn, cid, dealer_id: int | None, wanted: dict[int, int]) -> None:
    """Before an order is accepted: two orders must not get the same pieces."""
    if not tracked(conn, cid, dealer_id):
        return
    lock(conn, dealer_id)
    have, wait = on_hand(conn, cid, dealer_id), reserved(conn, cid, dealer_id)
    free = {i: sum(q for (p, place, _), q in have.items() if p == i and place != "damaged") - wait.get(i, 0) for i in wanted}
    short = {i: max(free[i], 0) for i, q in wanted.items() if q > free[i]}
    if short:
        n = names(conn, cid, short)
        raise HTTPException(409, "Not enough free stock: " + ", ".join(f"{n[i]}: {f} free, {wanted[i]} ordered" for i, f in short.items())
                            + ". Send less, or accept it as goods that come later.")
