"""Lifting (primary sale): cartons a dealer lifts from the company. Amount = cartons x pieces per carton x trade price."""
from decimal import ROUND_HALF_UP, Decimal

import pandas as pd
from sqlalchemy import text

from app.trade import prices as price_list

CENT = Decimal("0.01")


def line_amount(cartons, case_size, ptr, entered=None) -> Decimal:
    """The value of one lifting line. An entered amount is kept as written; otherwise it is worked out from the price.
    Raises ValueError (message = what to fix) for cartons that are not above zero, or no price and no entered amount."""
    cartons = Decimal(str(cartons))
    if cartons <= 0:
        raise ValueError("Cartons must be more than zero.")
    if entered is not None and not pd.isna(entered):
        if Decimal(str(entered)) < 0:
            raise ValueError("The amount cannot be negative.")
        return Decimal(str(entered)).quantize(CENT, ROUND_HALF_UP)
    if pd.isna(case_size) or pd.isna(ptr) or not case_size or not ptr:
        raise ValueError("The product has no pieces per carton or trade price: enter the amount.")
    return (cartons * int(case_size) * Decimal(str(ptr))).quantize(CENT, ROUND_HALF_UP)


def check_lifting(df, rep, conn, company_id):
    """Upload check: a day, a known dealer and product, cartons above zero; a blank amount is worked out from the price."""
    from app.factory.stock_uploads import check_company_delivery

    df = check_company_delivery(df, rep, conn, company_id)
    rep.add("cartons", "error", "`cartons` must be more than zero.", df.cartons <= 0)
    price = pd.read_sql(text("select sku, case_size, ptr from products where company_id = :cid"), conn,
                        params={"cid": company_id}).set_index("sku")
    amounts = df.amount.astype(object).copy()
    no_price = pd.Series(False, index=df.index)
    for i, r in df[df.sku.isin(price.index) & (df.cartons > 0)].iterrows():
        p = price.loc[r.sku]
        try:
            amounts[i] = float(line_amount(r.cartons, p.case_size, p.ptr, r.amount))
        except ValueError:
            no_price[i] = True
    rep.add("no_price", "error", "The product has no pieces per carton or trade price: give the `amount`.", no_price)
    df["amount"] = amounts
    return df


def day_lines(conn, cid, dealer_id: int, day) -> list[dict]:
    """Every product of the company with what this dealer lifted on the day (null when nothing)."""
    q = text(f"""select p.id product_id, p.sku, p.name, p.case_size, {price_list.PRICE_ON} ptr, l.cartons, l.amount
                from products p left join (select product_id, sum(cartons) cartons, sum(amount) amount from liftings
                    where company_id = :cid and dealer_id = :d and day = :day group by product_id) l on l.product_id = p.id
                where p.company_id = :cid order by p.name, p.sku""")
    return [dict(r) for r in conn.execute(q, {"cid": cid, "d": dealer_id, "day": day}).mappings()]


def save_day(conn, cid, dealer_id: int, day, lines: list[dict]) -> None:
    """The dealer lifted exactly these lines on the day (earlier lines of that day are replaced). Source tag `real`."""
    prices = {r.id: r for r in conn.execute(text(f"select p.id, p.case_size, {price_list.PRICE_ON} ptr from products p where p.company_id = :c"),
                                            {"c": cid, "day": day})}
    rows = []
    for i, ln in enumerate(lines, 1):
        p = prices.get(ln["product_id"])
        if p is None:
            raise ValueError(f"Line {i}: unknown product.")
        try:
            amount = line_amount(ln["cartons"], p.case_size, p.ptr, ln.get("amount"))
        except ValueError as e:
            raise ValueError(f"Line {i}: {e}")
        rows.append({"cid": cid, "d": dealer_id, "day": day, "p": p.id, "c": ln["cartons"], "a": amount})
    conn.execute(text("delete from liftings where company_id = :cid and dealer_id = :d and day = :day"),
                 {"cid": cid, "d": dealer_id, "day": day})
    if rows:
        conn.execute(text("""insert into liftings (company_id, day, dealer_id, product_id, cartons, amount, source_tag)
                             values (:cid, :day, :d, :p, :c, :a, 'real')"""), rows)
