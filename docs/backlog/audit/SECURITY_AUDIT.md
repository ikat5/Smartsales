# Security audit (AUD-003)

## How it works today

- Sign-in with email or mobile number and a password. Passwords are stored as scrypt hashes with a salt.
- The API gives a signed token (HS256): 8 hours, or 30 days for a salesman in the Android app.
- Role, company, dealer and salesman are read from the database, not from the token. They are cached for 30 seconds.
- Of 152 endpoints, 6 are public: `/health`, `/about-data`, `/auth/login`, `/auth/demo` and the two for upload templates. The API description (`/docs`, `/openapi.json`) is public too. All others need a sign-in, and business endpoints name their roles.
- An admin gets 403 on business data. A dealer sees only their own orders and a salesman only their own day.

Proof: `backend/tests/test_auth.py`, `test_roles.py`, `test_tenancy.py`, `test_trade_delivery.py`.

## Gaps

| Gap | Risk | Ticket |
|---|---|---|
| No limit on sign-in attempts | Passwords can be guessed by trying | AUTH-001 |
| A password reset does not end old sessions | A lost phone stays signed in for up to 30 days, unless the user is removed | AUTH-005 |
| No suspended state | A user can only be deleted | AUTH-005 |
| `/auth/demo` is public | Anyone can read the simulated demo company. It goes away when `demo` is deleted | AUTH-001 |
| The website keeps the token in `localStorage` | A script injected in the page could read it | Accepted for now |
| No record of who changed a login | Changes cannot be traced | ARC-004 |
| CI does not run the backend tests | A leak could be merged unseen | QA-001 |

A public shop sign-up adds a new open door. It needs a request limit, image checks and a cap on size.
