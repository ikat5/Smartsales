from datetime import date


def test_weather_covers_41_upazilas(q):
    r = q("""select count(distinct w.upazila_id) n from weather_daily w
             join admin_units u on u.id = w.upazila_id and u.level = 'upazila'""").n.iloc[0]
    assert r == 41


def test_weather_series_complete(q):
    s = q("""select upazila_id, min(date) first, max(date) last, count(*) n,
                    count(*) filter (where tmin_c is null or tmax_c is null or rain_mm is null) gaps,
                    bool_and(source_tag = 'real') real
             from weather_daily group by upazila_id""")
    assert (s["first"] == date(2022, 1, 1)).all()
    assert ((date.today() - s["last"]).map(lambda d: d.days) < 30).all()
    assert (s.n == (s["last"] - s["first"]).map(lambda d: d.days + 1)).all()
    assert (s.gaps == 0).all() and s.real.all()
