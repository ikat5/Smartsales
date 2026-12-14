"""Every raw source: where it lives, its label and licence, and how to get it by hand."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Source:
    folder: str  # under data/raw
    label: str
    licence: str
    needs: tuple[str, ...]  # glob patterns that must match at least one file
    get_it: str


SOURCES = (
    Source(
        "bd_retail_network",
        "PUBLIC_DATASET",
        "CC BY 4.0",
        ("shop_info_with_geo.csv", "product_target_for_shop.csv", "product_info.csv"),
        "Mendeley Data, DOI 10.17632/mgzvngzng2.1",
    ),
    Source(
        "bmd_weather",
        "PUBLIC_DATASET",
        "CC BY 4.0",
        ("*.csv",),
        "https://data.mendeley.com/datasets/tbrhznpwg9",
    ),
    Source(
        "bd_retailer_daily",
        "PUBLIC_DATASET",
        "CC BY 4.0",
        ("*.xlsx",),
        "https://data.mendeley.com/datasets/xwmbk7n3c8",
    ),
    Source(
        "worldpop",
        "PUBLIC_DATASET",
        "CC BY 4.0",
        ("*.tif",),
        "https://hub.worldpop.org (Bangladesh, 100 m, constrained, latest year)",
    ),
    Source(
        "boundaries",
        "PUBLIC_DATASET",
        "CC BY 3.0 IGO (geoBoundaries)",
        ("*ADM1*", "*ADM2*", "*ADM3*"),
        "https://www.geoboundaries.org (BGD ADM1-ADM3) or HDX COD-AB",
    ),
    Source(
        "osm",
        "PUBLIC_DATASET",
        "ODbL 1.0, credit OpenStreetMap contributors",
        ("*.osm.pbf",),
        "https://download.geofabrik.de/asia/bangladesh.html",
    ),
    Source(
        "open_meteo",
        "PUBLIC_DATASET",
        "Data CC BY 4.0; free API is for non-commercial use",
        ("*.parquet",),
        "https://open-meteo.com/en/docs/historical-weather-api",
    ),
    Source(
        "kaggle/bangladesh-weather-dataset",
        "PUBLIC_DATASET",
        "CC BY 4.0",
        ("*.csv",),
        "https://www.kaggle.com/datasets/yakinrubaiat/bangladesh-weather-dataset",
    ),
    *(
        Source(
            f"kaggle/{slug}",
            "PUBLIC_BENCHMARK",
            "Kaggle competition rules; no redistribution",
            ("*.csv",),
            f"https://www.kaggle.com/competitions/{slug}/data",
        )
        for slug in (
            "m5-forecasting-accuracy",
            "rossmann-store-sales",
            "walmart-recruiting-sales-in-stormy-weather",
            "store-sales-time-series-forecasting",
        )
    ),
)

# Manual sources that also have a stable official URL, fetched when missing.
MENDELEY = {
    "bd_retail_network": "mgzvngzng2",
    "bmd_weather": "tbrhznpwg9",
    "bd_retailer_daily": "xwmbk7n3c8",
}
_GB = (
    "https://www.geoboundaries.org/data/snapshots/"
    "1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/BGD"
)
DIRECT = {
    "boundaries": [
        f"{_GB}/{level}/geoBoundaries-BGD-{level}_simplified.geojson"
        for level in ("ADM1", "ADM2", "ADM3")
    ],
    "osm": ["https://download.geofabrik.de/asia/bangladesh-latest.osm.pbf"],
    "worldpop": [
        "https://data.worldpop.org/GIS/Population/Global_2015_2030/R2025A/2025/BGD/v1/100m/"
        "constrained/bgd_pop_2025_CN_100m_R2025A_v1.tif"
    ],
}
