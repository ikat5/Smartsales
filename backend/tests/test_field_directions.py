"""The road way on the SR's map: the road server is faked, so no test needs the internet. The endpoint is tested in
test_field_tracking_api.py, which has the market and the salesmen."""
import pytest
import requests

from app.field import directions

ME = (88.8560, 25.9310)


class Reply:
    def __init__(self, body, status=200):
        self.body, self.status = body, status

    def raise_for_status(self):
        if self.status >= 400:
            raise requests.HTTPError("no")

    def json(self):
        return self.body


ROUTE = {"code": "Ok", "routes": [{"distance": 3075.5, "duration": 263.3, "geometry": {"coordinates": [[88.857, 25.932], [88.869, 25.939]]}}]}


def test_road_way_joins_both_ends_to_the_road(monkeypatch):
    asked = []
    monkeypatch.setattr(directions.requests, "get", lambda url, **k: asked.append((url, k["params"]["overview"])) or Reply(ROUTE))
    w = directions.road_way(ME, (88.87, 25.94))
    assert (w["km"], w["minutes"], w["kind"]) == (3.08, 4, "road")
    assert w["path"] == [[88.856, 25.931], [88.857, 25.932], [88.869, 25.939], [88.87, 25.94]]
    directions.road_way(ME, (91.0, 25.1))
    assert asked[0][0].endswith("/88.856000,25.931000;88.870000,25.940000") and [o for _, o in asked] == ["full", "full"]


@pytest.mark.parametrize("reply", [Reply({}, 500), Reply({"code": "NoRoute", "routes": []}), Reply(None), requests.ConnectionError("down")])
def test_without_a_road_answer_it_says_straight_line_and_gives_no_time_and_no_path(monkeypatch, reply):
    def get(*a, **k):
        if isinstance(reply, Exception):
            raise reply
        return reply
    monkeypatch.setattr(directions.requests, "get", get)
    w = directions.road_way(ME, (88.87, 25.94))
    assert w["kind"] == "straight line" and w["minutes"] is None and 1.6 < w["km"] < 1.8 and w["path"] == []
