"""Demo data of lane B. Tag every row `simulated`, and make a second run change nothing.

One dealer for each upazila where the company has shops. The 010 numbers belong to no operator, so nobody real is called.
Lane C's seeder runs next, makes the markets and gives each one a dealer."""
from datetime import date

from sqlalchemy import text

from app.clock import DHAKA, now


def seed(conn, company_id, today: date | None = None) -> dict[str, int]:
    n = conn.execute(text("""insert into dealers (company_id, code, name, area, phone, source_tag)
        select :cid, 'DEMO-' || left(u.id, 27), left(u.name, 100) || ' Dealer', u.name,
               '+8801000' || lpad(cast(row_number() over (order by u.id) as text), 6, '0'), 'simulated'
        from admin_units u where u.id in (select upazila_id from shops where company_id = :cid)
        on conflict (company_id, code) do nothing"""), {"cid": company_id}).rowcount
    # Primary sales: each demo dealer lifts the three first priced products on each of the last three days.
    today = today or now().astimezone(DHAKA).date()
    lifts = conn.execute(text("""insert into liftings (company_id, day, dealer_id, product_id, cartons, amount, source_tag)
        select :cid, :today - g.n, d.id, p.id, 1 + (d.id + p.id + g.n) % 5,
               round((1 + (d.id + p.id + g.n) % 5) * p.case_size * p.ptr, 2), 'simulated'
        from dealers d, generate_series(1, 3) g(n),
             (select id, case_size, ptr from products where company_id = :cid and case_size > 0 and ptr > 0
              order by id limit 3) p
        where d.company_id = :cid and d.source_tag = 'simulated'
          and not exists (select 1 from liftings where company_id = :cid and dealer_id is not null and source_tag = 'simulated')"""),
                         {"cid": company_id, "today": today}).rowcount
    # Each dealer pays 60 % of a day's lifting the same day; every fourth dealer also gets a 500 refund.
    paid = conn.execute(text("""insert into dealer_cash (company_id, day, dealer_id, cash_in, cash_out, note, source_tag)
        select :cid, l.day, l.dealer_id, round(sum(l.amount) * 0.6, 2), case when l.dealer_id % 4 = 0 then 500 else 0 end,
               'Demo payment', 'simulated'
        from liftings l where l.company_id = :cid and l.dealer_id is not null and l.source_tag = 'simulated'
          and not exists (select 1 from dealer_cash where company_id = :cid and source_tag = 'simulated')
        group by l.day, l.dealer_id"""), {"cid": company_id}).rowcount
    return {"dealers": n, "liftings": lifts, "cash": paid}
