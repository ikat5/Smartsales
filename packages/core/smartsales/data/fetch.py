"""Idempotent downloads. Raw files are never overwritten."""

import hashlib
import shutil
import zipfile
from pathlib import Path

import requests

from smartsales.data.sources import DIRECT, MENDELEY, Source


def sha256(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


# Some hosts refuse the default library User-Agent; this names the client without personal details.
HEADERS = {"User-Agent": "smartsales-data-fetch/0.1"}


def download(url: str, dest: Path, expected: str | None = None) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    with requests.get(url, stream=True, timeout=120, headers=HEADERS) as response:
        response.raise_for_status()
        with part.open("wb") as f:
            for chunk in response.iter_content(1 << 20):
                f.write(chunk)
    if expected and sha256(part) != expected:
        part.unlink()
        raise ValueError(f"hash mismatch for {dest.name}")
    part.rename(dest)


def missing(source: Source, raw: Path) -> list[str]:
    folder = raw / source.folder
    return [p for p in source.needs if not any(folder.glob(p))]


def fetch_public(source: Source, raw: Path) -> list[str]:
    """Fetch a source that has a stable official URL. Returns warnings."""
    folder = raw / source.folder
    warnings = []
    if source.folder in MENDELEY:
        api = f"https://data.mendeley.com/public-api/datasets/{MENDELEY[source.folder]}"
        response = requests.get(api, timeout=60)
        response.raise_for_status()
        for item in response.json()["files"]:
            dest = folder / Path(item["filename"]).name  # name from the server: no directories
            details = item["content_details"]
            if not dest.exists():
                download(details["download_url"], dest, details["sha256_hash"])
            elif sha256(dest) != details["sha256_hash"]:
                warnings.append(f"{dest.name}: hash differs from the published one; check by hand")
    elif source.folder in DIRECT and missing(source, raw):
        for url in DIRECT[source.folder]:
            dest = folder / url.rsplit("/", 1)[1]
            if not dest.exists():
                download(url, dest)
    return warnings


def unzip_all(folder: Path) -> list[str]:
    """Extract every archive next to itself. Returns the ones that could not be read."""
    skipped: list[str] = []

    def extract(archive: Path) -> None:
        try:
            with zipfile.ZipFile(archive) as z:  # extract() strips absolute and ".." paths
                for name in z.namelist():
                    if not (folder / name).exists():
                        z.extract(name, folder)
        except (RuntimeError, zipfile.BadZipFile):  # password-protected or damaged
            skipped.append(archive.name)

    for archive in sorted(folder.glob("*.zip")):
        extract(archive)
    # Some competitions ship zips inside the zip.
    for inner in sorted(folder.glob("*.csv.zip")):
        if not inner.with_suffix("").exists() and inner.name not in skipped:
            extract(inner)
    return skipped


def fetch_kaggle(folder: Path, handle: str, competition: bool) -> str | None:
    """Download unless the folder already has files. Returns a message on failure."""
    if not (folder.is_dir() and any(folder.iterdir())):
        import kagglehub

        get = kagglehub.competition_download if competition else kagglehub.dataset_download
        try:
            cached = Path(get(handle))
        except Exception as exc:  # a missing benchmark must not stop the pipeline
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in (401, 403):
                return (
                    f"{handle}: Accept this competition's rules on kaggle.com (for closed "
                    "competitions: Late Submission → accept rules), or download the zip from its "
                    f"Data tab into {folder}/, then rerun"
                )
            return f"{handle}: download failed ({type(exc).__name__}, status {status})"
        partial = folder.with_name(folder.name + ".part")
        shutil.copytree(cached, partial, dirs_exist_ok=True)
        if folder.exists():
            folder.rmdir()  # empty, checked above
        partial.rename(folder)
    if skipped := unzip_all(folder):
        return f"{handle}: could not unzip (password-protected or damaged): {', '.join(skipped)}"
    return None
