.PHONY: setup lint test api worker dev contract data migrate seed forecast targets network beats trucks load

setup:
	uv sync
	git config core.hooksPath >/dev/null || uv run pre-commit install

lint:
	uv run ruff check .
	uv run ruff format --check .
	uv run mypy

test:
	uv run pytest

api:
	uv run uvicorn smartsales_api.main:app --reload --reload-dir apps/api --reload-dir packages/core --port 8000

worker:
	uv run python -m smartsales_api.jobs.worker

dev:
	uv run honcho start

contract:
	uv run python scripts/export_openapi.py

data:
	uv run --env-file .env python pipelines/download.py
	uv run python pipelines/build_reference.py
	uv run python pipelines/make_synthetic.py

migrate:
	uv run --env-file .env alembic upgrade head

seed: migrate
	uv run --env-file .env python pipelines/seed_db.py

forecast:
	uv run python pipelines/train_forecast.py

targets:
	uv run python pipelines/train_targets.py

network:
	uv run python pipelines/compare_distribution.py

beats:
	uv run python pipelines/plan_beats.py

trucks:
	uv run python pipelines/plan_trucks.py

load:
	uv run python pipelines/load_results.py
