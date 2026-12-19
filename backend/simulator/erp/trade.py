"""Demo data of lane B. Tag every row `simulated`, and make a second run change nothing.

One dealer for each upazila where the company has shops. The 010 numbers belong to no operator, so nobody real is called.
Lane C's seeder runs next, makes the markets and gives each one a dealer."""
from sqlalchemy import text


def seed(conn, company_id) -> dict[str, int]:
    n = conn.execute(text("""insert into dealers (company_id, code, name, area, phone, source_tag)
        select :cid, 'DEMO-' || left(u.id, 27), left(u.name, 100) || ' Dealer', u.name,
               '+8801000' || lpad(cast(row_number() over (order by u.id) as text), 6, '0'), 'simulated'
        from admin_units u where u.id in (select upazila_id from shops where company_id = :cid)
        on conflict (company_id, code) do nothing"""), {"cid": company_id}).rowcount
    return {"dealers": n}
