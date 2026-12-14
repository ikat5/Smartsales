"""One manifest per trained model folder: what was trained, on what, under which licence."""

import hashlib
import json
import subprocess
from datetime import UTC, datetime
from importlib.metadata import version
from pathlib import Path
from typing import Any


def file_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def git_commit(root: Path) -> str:
    """Current commit, marked when the working tree has uncommitted changes."""

    def git(*args: str) -> str:
        result = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True)
        return result.stdout.strip()

    commit = git("rev-parse", "HEAD") or "unknown"
    return f"{commit}+uncommitted" if git("status", "--porcelain") else commit


def write_manifest(folder: Path, root: Path, packages: list[str], **fields: Any) -> None:
    content = {
        "created": datetime.now(UTC).isoformat(timespec="seconds"),
        "git_commit": git_commit(root),
        "packages": {name: version(name) for name in packages},
    } | fields
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "manifest.json").write_text(json.dumps(content, indent=2, default=str) + "\n")
