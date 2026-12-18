"""OSRM dataset for the normal-season road network: clip the Bangladesh PBF, build the MLD files, serve them locally.

  python -m etl.osrm build     # clip + extract + partition + customize (skipped when nothing changed)
  python -m etl.osrm serve     # osrm-routed on 127.0.0.1:5000, until `stop`
  python -m etl.osrm stop
Files: data/derived/osrm/ (git-ignored). manifest.json records the source, bbox, image and profile that made them.
Every container runs with LIMITS and no restart policy. The Docker service itself is managed by the user.
"""
import hashlib
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone

import osmium
import requests

from etl.common import DERIVED_DIR, RAW_DIR, load_yaml, log

L = log("etl.osrm")
PBF = RAW_DIR / "osm" / "bangladesh-latest.osm.pbf"
OUT = DERIVED_DIR / "osrm"
CLIP = OUT / "sylhet.osm.pbf"
MANIFEST = OUT / "manifest.json"
LIMITS = ["--memory=3g", "--memory-swap=3g", "--cpus=2"]  # the laptop has 8 GB and froze once: never loosen these
BIND = "127.0.0.1:5000"
SERVER = "smartsales-osrm"
MIN_FREE_MB, MIN_DISK_GB = 2000, 5


def clip(bbox: list[float]) -> dict:
    """Keep complete `highway` ways with a node in the bbox (the road graph's rule) and turn restrictions between them.

    `route=ferry` ways are left out on purpose: the normal network is roads only, boats belong to the monsoon graph.
    A leftover `construction` tag on a finished road (highway=primary etc.) is dropped, because the car profile closes
    such roads: it cut the Raniganj bridge (R241, open since 2022) and sent Shalla and Derai on 110 km detours.
    """
    x0, y0, x1, y1 = bbox
    kept, n = set(), {"ways": 0, "oneway": 0, "restrictions": 0, "stale_construction_tags": 0}
    nodes = OUT / "nodes.tmp"  # node positions on disk: in memory they take over 2 GB
    nodes.unlink(missing_ok=True)
    fp = (osmium.FileProcessor(str(PBF)).with_locations(f"sparse_file_array,{nodes}")
          .with_filter(osmium.filter.KeyFilter("highway", "restriction")))
    tmp = CLIP.with_name("clip.tmp.osm.pbf")
    with osmium.BackReferenceWriter(str(tmp), ref_src=str(PBF), overwrite=True, remove_tags=False) as w:
        for o in fp:
            if o.is_way() and "highway" in o.tags:
                if any(nd.location.valid() and x0 <= nd.lon <= x1 and y0 <= nd.lat <= y1 for nd in o.nodes):
                    tags = dict(o.tags)
                    stale = tags["highway"] != "construction" and tags.pop("construction", None) is not None
                    w.add(o.replace(tags=tags) if stale else o)
                    n["stale_construction_tags"] += stale
                    kept.add(o.id)
                    n["ways"] += 1
                    n["oneway"] += o.tags.get("oneway") in ("yes", "-1", "1", "true")
            elif o.is_relation() and o.tags.get("type") == "restriction":
                ways = [m.ref for m in o.members if m.type == "w"]
                if ways and all(r in kept for r in ways):
                    w.add(o)
                    n["restrictions"] += 1
    nodes.unlink(missing_ok=True)
    if not n["ways"]:
        raise RuntimeError(f"no roads inside {bbox}")
    tmp.rename(CLIP)
    return n


def resources() -> None:
    """Print RAM, disk and containers; refuse to go on when the machine is already busy."""
    for cmd in (["free", "-h"], ["df", "-h", str(OUT)], ["docker", "ps"]):
        print(subprocess.run(cmd, check=True, capture_output=True, text=True).stdout, flush=True)
    with open("/proc/meminfo") as f:
        avail = next(int(line.split()[1]) // 1024 for line in f if line.startswith("MemAvailable"))
    disk = os.statvfs(OUT)
    if avail < MIN_FREE_MB or disk.f_bavail * disk.f_frsize < MIN_DISK_GB * 2**30:
        raise SystemExit(f"Not started: {avail} MB RAM available (need {MIN_FREE_MB}) or under {MIN_DISK_GB} GB disk.")
    if subprocess.run(["docker", "ps", "-q"], check=True, capture_output=True, text=True).stdout.strip():
        raise SystemExit("Not started: another container is running.")


def _inputs(cfg: dict) -> dict:
    """Everything that decides the dataset; a change in any of these means a rebuild."""
    if not PBF.exists():
        raise SystemExit(f"{PBF} is missing: run `python -m etl.osm` first")
    x0, y0, x1, y1 = cfg["bbox"]
    p = load_yaml("engines.yaml")["roads"]["bbox_pad_deg"]
    with open(PBF, "rb") as f:
        sha = hashlib.file_digest(f, "sha256").hexdigest()
    return {"source": PBF.name, "source_bytes": PBF.stat().st_size, "source_sha256": sha,
            "bbox": [round(v, 6) for v in (x0 - p, y0 - p, x1 + p, y1 + p)], "image": cfg["osrm"]["image"],
            "profile": cfg["osrm"]["profile"], "algorithm": "mld", "clip_rule": "highway ways + turn restrictions, no ferries, no stale construction tags"}


def valid(inputs: dict) -> bool:
    if not MANIFEST.exists():
        return False
    m = json.loads(MANIFEST.read_text())
    return m["inputs"] == inputs and all(
        (OUT / f).exists() and (OUT / f).stat().st_size == size for f, size in m["files"].items())


def _step(image: str, *cmd: str) -> float:
    resources()
    t0 = time.time()
    run = ["docker", "run", "--rm", "--name", f"{SERVER}-build", *LIMITS, "--network", "none",
           "--user", f"{os.getuid()}:{os.getgid()}", "-v", f"{OUT}:/data", image, *cmd]
    L.info("%s", " ".join(run))
    subprocess.run(run, check=True)
    return round(time.time() - t0, 1)


def build() -> None:
    cfg = load_yaml("etl.yaml")
    OUT.mkdir(parents=True, exist_ok=True)
    inputs = _inputs(cfg)
    if valid(inputs):
        L.info("reused: source, bbox, image and profile are unchanged (%s)", MANIFEST)
        return
    resources()
    roads = clip(inputs["bbox"])
    L.info("clip: %s, %.1f MB", roads, CLIP.stat().st_size / 1e6)
    img, secs = inputs["image"], {}
    secs["extract"] = _step(img, "osrm-extract", "--threads", "2", "-p", f"/opt/{inputs['profile']}.lua", "/data/sylhet.osm.pbf")
    secs["partition"] = _step(img, "osrm-partition", "--threads", "2", "/data/sylhet.osrm")
    secs["customize"] = _step(img, "osrm-customize", "--threads", "2", "/data/sylhet.osrm")
    digest = subprocess.run(["docker", "image", "inspect", "--format", "{{index .RepoDigests 0}}", img], check=True,
                            capture_output=True, text=True).stdout.strip()
    files = {f.name: f.stat().st_size for f in sorted(OUT.glob("sylhet.os*"))}
    MANIFEST.write_text(json.dumps({"inputs": inputs, "image_digest": digest, "docker_limits": LIMITS, "seconds": secs,
                                    "roads": roads, "built_at": datetime.now(timezone.utc).isoformat(),
                                    "files": files}, indent=1))
    L.info("built %d files, %.1f MB", len(files), sum(files.values()) / 1e6)


def serve() -> None:
    inputs = _inputs(load_yaml("etl.yaml"))
    if not valid(inputs):
        raise SystemExit("The OSRM dataset is missing or out of date: run `python -m etl.osrm build`.")
    resources()
    subprocess.run(["docker", "run", "--rm", "-d", "--name", SERVER, *LIMITS, "-p", f"{BIND}:5000",
                    "-v", f"{OUT}:/data:ro", inputs["image"], "osrm-routed", "--algorithm", "mld", "/data/sylhet.osrm"],
                   check=True)
    x0, y0, x1, y1 = inputs["bbox"]
    for _ in range(30):
        try:
            r = requests.get(f"http://{BIND}/nearest/v1/driving/{(x0 + x1) / 2},{(y0 + y1) / 2}", timeout=2).json()
            if r.get("code") == "Ok":
                L.info("OSRM answers on http://%s", BIND)
                return
        except requests.RequestException:
            pass
        time.sleep(1)
    stop()
    raise SystemExit("OSRM did not answer within 30 s; the container was stopped.")


def stop() -> None:
    subprocess.run(["docker", "stop", SERVER], check=False)


if __name__ == "__main__":
    {"build": build, "serve": serve, "stop": stop}[sys.argv[1] if len(sys.argv) == 2 else "build"]()
