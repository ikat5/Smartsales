"""Write the API's OpenAPI schema to contracts/openapi.json."""

import json
from pathlib import Path

from smartsales_api.main import app

out = Path(__file__).resolve().parents[1] / "contracts" / "openapi.json"
out.write_text(json.dumps(app.openapi(), indent=2, sort_keys=True) + "\n")
print(f"wrote {out.name}")
