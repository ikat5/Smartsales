"""One picture for each product and shop: who may set it, who may see it, and that it stays inside the company."""
import io

from PIL import Image

from tests.test_day_plan_api import D, _clock, cl, get, plan, w  # noqa: F401  (the company of the plan tests)


def jpg(color="red"):
    b = io.BytesIO()
    Image.new("RGB", (30, 30), color).save(b, "JPEG")
    return b.getvalue()


def put(w, who, path, data=None, code=200):  # noqa: F811
    r = cl.put(path, headers=w.h[who], files={"photo": ("p.jpg", data or jpg(), "image/jpeg")})
    assert r.status_code == code, r.text
    return r.json()


def test_a_product_picture_reaches_the_salesman(w):  # noqa: F811
    path = f"/pictures/products/{w.p}"
    assert cl.get(path, headers=w.h["s1"]).status_code == 404
    first = put(w, "boss", path)["picture"]
    second = put(w, "boss", path, jpg("blue"))["picture"]
    assert first != second  # a new address, so no phone keeps the old picture
    plan(w, (w.sr[0], "A", ["a1"]))
    assert next(p for p in get(w, "s1", "/field/sr/products") if p["id"] == w.p)["picture"] == second
    r = cl.get(second, headers=w.h["d1"])
    assert r.content == jpg("blue") and r.headers["content-type"] == "image/jpeg"
    p = get(w, "boss", f"/products/{w.p}")
    assert cl.put(f"/products/{w.p}", headers=w.h["boss"], json={"sku": p["sku"], "name": "New name", "ptr": 100}).status_code == 200
    assert cl.get(second, headers=w.h["s1"]).status_code == 200  # an edit of the product keeps it
    for who in ("d1", "s1"):
        put(w, who, path, code=403)
    put(w, "boss", "/pictures/products/999999999", code=404)
    assert cl.get(path).status_code == 401
    assert cl.put(path, headers=w.h["boss"], files={"photo": ("a.txt", b"hello", "image/jpeg")}).status_code == 422


def test_a_shop_picture_is_set_by_its_own_salesman(w):  # noqa: F811
    path = f"/pictures/shops/{w.shop['a1']}"
    plan(w, (w.sr[0], "A", ["a1"]), day=D)
    v = put(w, "s1", path)["picture"]
    shop = get(w, "s1", "/field/sr/routes")["routes"][0]["shops"][0]
    assert shop["picture"] == v and get(w, "s1", "/field/sr/route-map")["shops"][0]["picture"] == v
    assert cl.get(v, headers=w.h["d1"]).status_code == 200
    assert cl.get(v, headers=w.h["d2"]).status_code == 404  # another dealer
    put(w, "d2", path, code=404)
    assert cl.get(f"/pictures/shops/{w.shop['a2']}", headers=w.h["s1"]).status_code == 404
