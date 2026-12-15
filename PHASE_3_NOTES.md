# Phase 3 handover notes: backend core

## Run
```bash
cd backend
.venv/bin/alembic upgrade head                 # 0003: jobs.params/result, uploads.path
.venv/bin/uvicorn app.main:app --reload        # API, docs at /docs
.venv/bin/python -m app.jobs                   # worker (polls every 2 s); --once drains the queue and exits
SMARTSALES_PASSWORD=... .venv/bin/python -m app.manage create-user you@example.com --role admin
.venv/bin/pytest -v                            # 53 tests, ~7 min (Neon round trip ~0.4 s)
```
**Before anyone can sign in**, add `JWT_SECRET` (at least 32 random characters) to `.env`. Until then, token routes answer 503. Tests set their own random secret.

## What exists
- **Auth** (`app/security.py`, `routers/auth.py`):
  - HS256 JWT, valid for 8 h. Passwords are hashed with scrypt (stdlib).
  - Roles are `admin` and `company_user`. Role and company are read from the DB on every request, not from the token.
  - `POST /auth/demo` signs in the shared passwordless demo user (company `demo`).
- **Tenancy:** company routes get their company only through the `company` / `writable_company` dependencies.
  - A company_user is pinned to their own company.
  - An admin must pass `?company_id=`.
  - The demo company is **read-only** for non-admins (403 on writes).
- **Company** (`routers/company.py`):
  - `GET /company`.
  - `PUT /company/profile`: factory city (5 options), budgets, financing, current distribution (the 7 options of section 6.3), salesman count.
  - `DELETE /company/data`: deletes every company-owned row and the uploaded files. It keeps the users and the company row.
- **Products:** CRUD at `/products`; checks `ptr <= mrp`; a duplicate SKU returns 409.
- **Costs** (`routers/costs.py`):
  - `GET /costs`: platform seeds overlaid by the company's overrides, plus a `quote_needed` list.
  - `GET /vendors`, `GET /vendor-quotes`.
  - Admin only: `PUT /admin/costs/{key}` (platform or `?company_id=` override, checked by `etl.costs.validate`) and `POST /admin/vendor-quotes` (the quote replaces the value, the tag becomes `real` and the unit must match).
  - Admin only: `GET/POST /admin/companies` (creates a company and its first user).
  - `etl.costs` no longer overwrites `Admin edit…` rows (as before, it never overwrote `Vendor quote…` rows).
- **Uploads** (`app/uploads.py`, `routers/uploads.py`):
  - Templates for shops, products, sales, stock, salesmen and visits.
  - `POST /uploads` returns the quality report; `POST /uploads/{id}/confirm` returns 202 + `job_id`; poll `GET /jobs/{id}`.
  - Rows with errors are excluded and counted, never dropped silently. Loaded rows are tagged `real`.
  - Files are stored in `data/uploads/<company_id>/` (git-ignored).
- **Jobs** (`app/jobs.py`): a queue on the `jobs` table (`FOR UPDATE SKIP LOCKED`). Handler `load_upload`.

## Known gaps / decisions
- **Queue:** Postgres instead of Redis + RQ, because Redis cannot run here (the Docker daemon refuses this user). The API only enqueues and reads, so the queue can move to RQ later without API changes.
- **Stuck jobs:** a worker killed mid-job leaves that job `running`. Nothing requeues it yet.
- **Date formats:** dates must be ISO (`YYYY-MM-DD`). The common Bangladeshi `dd/mm/yyyy` is rejected with a clear message rather than guessed.
- **History check:** it uses the uploaded file only, not sales already in the DB.
- **Visits:** they have no natural key. A re-upload replaces the same salesmen's visits inside the file's time window.
- **Loading:** rows load with `executemany`. That is fine for demo-sized files; very large files would need COPY.
- **Error format:** errors are FastAPI's default `{"detail": ...}`. There is no OpenAPI contract file yet.

## Next phase needs
- Engines read company data with `company_id`; demo sales are `simulated`, uploaded sales are `real`.
- Use `jobs.enqueue(conn, cid, kind, params)` + a `HANDLERS` entry for engine runs. Results are cached per company.
- Respect `quote_needed` costs from `GET /costs` (banner rule, section 6.3).
