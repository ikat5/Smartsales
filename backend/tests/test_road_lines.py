"""Road lines for the maps. The road server is faked; a straight line must never come out."""
import pytest
import requests

from app import road_lines as R
from app.road_lines import light  # the real one: conftest replaces it in the module

A, B, C = (91.0, 24.0), (91.01, 24.01), (91.02, 24.0)
BEND = [[91.0, 24.0], [91.0, 24.01], [91.01, 24.01]]


def answer(*coords):
    return {"code": "Ok", "routes": [{"geometry": {"coordinates": list(coords)}}]}


def test_asks_once_for_all_stops_and_keeps_the_answer(monkeypatch):
    asked = []
    monkeypatch.setattr(R, "_get", lambda url: asked.append(url) or answer(*BEND))
    assert R.roads_through([[A, B], [A, A, B]]) == [BEND, BEND] and len(asked) == 1  # a repeated stop adds nothing
    assert asked[0].endswith("/91.000000,24.000000;91.010000,24.010000")
    assert R.roads_through([[], [A], [A, A]]) == [[], [], []] and len(asked) == 1


def test_a_long_way_is_asked_in_parts_that_join(monkeypatch):
    monkeypatch.setattr(R, "MOST_STOPS", 2)
    assert R.roads_through([[A, B, C]]) == [[list(A), list(B), list(C)]]


@pytest.mark.parametrize("reply", [requests.ConnectionError("down"), {"code": "Ok", "routes": []}, None, {}])
def test_no_answer_gives_no_line_and_leaves_the_server_alone_for_a_while(monkeypatch, reply):
    asked = []

    def get(url):
        asked.append(url)
        if isinstance(reply, Exception):
            raise reply
        return reply
    monkeypatch.setattr(R, "_get", get)
    assert R.roads_through([[A, B], [B, C]]) == [[], []] and len(asked) == 1
    R.reset()
    monkeypatch.setattr(R, "_get", lambda url: answer(*BEND))
    assert R.roads_through([[A, B]]) == [BEND]  # a failure is not remembered as an answer


def test_no_road_between_the_places_is_an_answer(monkeypatch):
    asked = []
    monkeypatch.setattr(R, "_get", lambda url: asked.append(url) or {"code": "NoRoute"})
    assert R.roads_through([[A, B]]) == [[]] and R.roads_through([[A, B]]) == [[]] and len(asked) == 1


def test_stops_asking_when_the_time_is_over():
    assert R.roads_through([[A, B]], seconds=0) == [[]]


def test_shop_lines_take_the_stored_road_first(monkeypatch):
    stored = {("s1", "s2"): dict(km=1.0, path=BEND)}
    asked = []
    monkeypatch.setattr(R, "_get", lambda url: asked.append(url) or answer([1, 1], [2, 2]))
    assert R.shop_lines([[(1, *A), (2, *B)], [(2, *B), (3, *C)]], stored) == [BEND, [[1, 1], [2, 2]]] and len(asked) == 1


def test_a_road_keeps_its_bends_and_loses_only_points_on_a_line():
    assert light([[91.0, 24.0], [91.005, 24.0], [91.01, 24.0], [91.01, 24.01]]) == [[91.0, 24.0], [91.01, 24.0], [91.01, 24.01]]
