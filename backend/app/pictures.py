"""SQL for the path of a picture, with its version, so a phone keeps the picture until it changes. The endpoints are in routers/pictures.py."""

PRODUCT = "case when p.attrs ? 'picture' then '/pictures/products/' || p.id || '?v=' || (p.attrs->'picture'->>'v') end"
# the salesman's or dealer's own picture first, else the one the owner sent when joining
SHOP = """case when s.attrs ? 'picture' then '/pictures/shops/' || s.id || '?v=' || (s.attrs->'picture'->>'v')
    else (select '/pictures/shops/' || s.id || '?v=' || (a.photos->0->>'id') from shop_applications a where a.shop_id = s.id and jsonb_array_length(a.photos) > 0 order by a.id desc limit 1) end"""
