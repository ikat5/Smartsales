from etl.calendar import FESTIVALS, STATUSES, build_events
from etl.common import load_yaml


def test_calendar_loaded_with_statuses(q):
    df = q("select event_key, kind, start_date, end_date, status, source_tag from calendar_events")
    assert set(df.status) <= STATUSES
    assert {"observed", "expected"} <= set(df.status)
    for key in FESTIVALS:
        ev = df[df.event_key == key]
        assert len(ev) == 6 and ev[ev.start_date.astype(str) >= "2027-01-01"].status.eq("expected").all()
    assert (df[df.status == "expected"].source_tag == "estimated").all()


def test_ramadan_run_up_is_30_days_before_eid():
    df = build_events(load_yaml("calendar_bd.yaml"))
    ru = df[df.event_key == "ramadan_run_up"]
    eid = df[df.event_key == "eid_ul_fitr"].start_date.sort_values().values
    assert len(ru) == len(eid) == 6
    assert ((ru.end_date - ru.start_date).map(lambda d: d.days) == 29).all()


def test_wrapping_season_crosses_year():
    df = build_events(load_yaml("calendar_bd.yaml"))
    w = df[df.event_key == "winter_wedding"]
    assert ((w.end_date.map(lambda d: d.year) - w.start_date.map(lambda d: d.year)) == 1).all()
    assert w.start_date.min().year == 2021  # covers Jan-Feb 2022
