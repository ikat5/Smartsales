# One website serves one company, and shops join through a request

On 26 and 27 Dec 2026 the project owner decided that one website serves one company. Another customer gets its own copy of the site and its own database. The same decision set opened the product to shop owners, who sign up themselves.

## Decisions

- **`SITE_COMPANY`** (environment, company slug) names the company of the site. Shop sign-up goes to that company only. While it is set, a second company cannot be created. Without it, sign-up answers 503 and the site works as before.
- **The `company_id` columns and checks stay.** Removing them would touch almost every query and test and would give the user nothing.
- **A shop that asks to join is not a shop yet.** It is a row in `shop_applications`. Forecasts, maps and reports read every row of `shops`, so an unchecked shop must not be there. Approval creates the `shops` row, puts it on a route and links the login.
- **A shop's own order starts as `requested`.** The dealer's yes makes it `placed`, and from there the delivery works as for a salesman's order. A no makes it `cancelled`. Sales, reports and the delivery list never count a `requested` order.
- **Distance is a sign, not a lock.** The reviewer sees how far the salesman stood from the place the owner gave.
- **Possible duplicates are shown, never merged.** Approving one needs a written reason.
- **No SMS check of the mobile number** in version 1. The salesman confirms the number during the visit.

## Who owns what

| Data | Belongs to | Who may change it |
|---|---|---|
| Shop request | the owner, and the dealer of the nearest market | owner: before a salesman is sent, or after a rejection. Dealer or company: market (company only), salesman, decision |
| Verification visit | the salesman who made it | nobody after it is sent |
| Shop order | the shop, and the dealer of its market | shop: creates it. Dealer: accepts, lowers or rejects it once, then delivers |
| Order and request history | the company | nobody: rows are only added |

## Who may do what

| Action | Shop owner | Salesman | Dealer | Company | Platform admin |
|---|---|---|---|---|---|
| Sign up, correct the request | own | no | no | no | no |
| See a request and its photos | own | only while assigned to it | sent to it | all | no |
| Choose the market | no | no | no | yes | no |
| Send a salesman | no | no | salesmen who worked in its markets in the last 60 days | anyone | no |
| Record the visit | no | own task | no | no | no |
| Approve, reject, ask for a new visit | no | no | own | all | no |
| See products with prices, order | after approval | during a visit | no | no | no |
| Accept, lower or reject a shop's order | no | no | own | no | no |

The backend enforces every line; the menus only follow it.

## Considered options

- **A `pending` flag on `shops`.** Rejected: every engine, map and report query would need the filter, and one that is missed would change numbers in silence.
- **Reserving stock when a shop orders.** Not possible yet: dealers have no stock ledger. Until then the dealer's answer says what is available.

## Consequences

- `orders.salesman_id` is nullable: a shop's own order has no salesman. Reports by salesman show such orders as "Shop order".
- Limits against abuse (wrong passwords, sign-ups) are counted in the memory of the one API process. With more than one process they must move to the database.
