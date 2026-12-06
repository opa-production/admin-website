# Backend: aggregate endpoint for page charts (optional, recommended)

The admin redesign adds an "at a glance" chart strip (or right-hand column) to
every list page. **It works today with no backend changes**, but for most pages
the numbers come from a *sample*:

- `js/core/insights.js` reads up to 4 pages × 50 rows (≤ 200 rows) from the list
  endpoint the page already uses, and charts those.
- When the table is bigger than the sample, each card says so
  ("latest 200 of 1,284").
- If a list response includes a `counts` object (`{ "pending": 12, ... }`), the
  status breakdown uses it, so that card already covers the whole table.

Pages that are **already exact** (they use existing aggregate endpoints):
Dashboard, Bookings (`/admin/dashboard/booking-trends`), Revenue, B2B Revenue,
Verifications, Notifications (`/admin/dashboard/stats`, `/kyc-stats`),
Moderation (`/admin/ratings/stats`), Fuel Prices.

To make the rest exact — and cheaper (one small request instead of up to four
list pages) — add one aggregate endpoint.

---

## 1. `GET /admin/insights/{resource}`

Query params:

| param  | default | meaning                                   |
|--------|---------|-------------------------------------------|
| `days` | `30`    | length of the daily series (max 90)       |
| `months` | `6`   | length of the monthly series (max 24)     |

Response:

```json
{
  "resource": "withdrawals",
  "total": 1284,
  "by_status": { "pending": 12, "approved": 1100, "rejected": 172 },
  "daily":   [{ "date": "2026-11-07", "count": 9,  "amount": 41200.0 }],
  "monthly": [{ "month": "2026-07",   "count": 210, "amount": 980000.0 }],
  "extra": { "is_active": { "true": 380, "false": 32 } }
}
```

- `daily` has exactly `days` entries ending today (zero-filled), oldest first.
- `monthly` has exactly `months` entries ending this month (zero-filled).
- `amount` is the sum of the resource's money field in KES; omit (or `null`) for
  resources without one.
- `extra` holds a second breakdown where the page shows one (see table).
- Same auth and role rules as the matching list endpoint (403 where the list
  would 403).

### Resources

`{resource}` is the admin page id. Fields to group / sum by:

| resource                | table / list it mirrors                  | `by_status` field     | date field       | amount field     | `extra`        |
|-------------------------|------------------------------------------|-----------------------|------------------|------------------|----------------|
| `hosts`                 | `/admin/hosts`                           | `kyc_status`          | `created_at`     | —                | `is_active`    |
| `clients`               | `/admin/clients`                         | `kyc_status`          | `created_at`     | —                | `is_active`    |
| `cars`                  | `/admin/cars`                            | `verification_status` | `created_at`     | —                | `is_hidden`    |
| `payment-methods`       | `/admin/payment-methods`                 | method type           | `created_at`     | —                | —              |
| `withdrawals`           | `/admin/withdrawals`                     | `status`              | `created_at`     | `amount`         | —              |
| `refunds`               | `/admin/refunds`                         | `status`              | `created_at`     | `amount_refund`  | —              |
| `deposit-claims`        | `/admin/deposit-claims`                  | `status`              | `created_at`     | `amount`         | —              |
| `waiver-claims`         | `/admin/waiver-claims`                   | `status`              | `created_at`     | `amount`         | —              |
| `stellar`               | `/admin/stellar/transactions`            | `status`              | `created_at`     | `amount_kes`     | —              |
| `referrals`             | `/admin/referrals/clients`               | `kind`                | `joined_at`      | —                | —              |
| `referral-earnings`     | client referral earnings                 | `status`              | `created_at`     | `amount_ksh`     | —              |
| `affiliates`            | `/admin/affiliates/applications`         | `status`              | `created_at`     | —                | —              |
| `subscribers`           | `/admin/subscribers`                     | `status`              | `created_at`     | —                | —              |
| `support`               | `/admin/support/conversations`           | `status`              | `created_at`     | —                | —              |
| `feedback`              | `/admin/feedback`                        | `rating`              | `created_at`     | —                | —              |
| `b2b`                   | `/admin/b2b/access-requests`             | `status`              | `created_at`     | —                | —              |
| `b2b-fleet`             | `/admin/b2b/fleet/cars`                  | review state          | `created_at`     | —                | —              |
| `b2b-support`           | `/admin/b2b/support/threads`             | `status`              | `last_message_at`| —                | —              |
| `b2b-testimonials`      | `/admin/testimonials`                    | `status`              | `created_at`     | —                | —              |
| `newsroom`              | `/admin/newsroom/articles`               | `status`              | `published_at`   | —                | —              |
| `status-incidents`      | `/admin/status/incidents`                | `status`              | `created_at`     | —                | —              |
| `chauffeur-applications`| chauffeur applications                   | `status`              | `submitted_at`   | —                | —              |
| `chauffeur-drivers`     | chauffeurs                               | `status`              | `created_at`     | —                | —              |
| `driving-licences`      | driving licences                         | `verified`            | `created_at`     | —                | —              |
| `chauffeur-hires`       | chauffeur bookings                       | `status`              | `created_at`     | `total`          | —              |
| `chauffeur-withdrawals` | chauffeur payouts                        | `status`              | `created_at`     | `amount`         | —              |
| `chauffeur-refunds`     | chauffeur refunds                        | `status`              | `created_at`     | `amount`         | —              |
| `admins`                | `/admin/admins`                          | `role`                | `created_at`     | —                | `is_active`    |

Unknown `{resource}` → `404`. One SQL `GROUP BY` per breakdown plus one per
series is enough; no new tables.

## 2. Cheaper alternative: `counts` on list endpoints

If a new endpoint is too much for now, adding a `counts` object (status → total
across the whole table, ignoring paging) to each list response already makes
the status cards exact — `insights.js` picks it up automatically. Several
endpoints (affiliates, waiver claims) already do this.

## Frontend follow-up once (1) ships

In `js/core/insights.js`, `insightsSample()` should call
`GET /admin/insights/{page}` first and fall back to sampling on 404, mapping
`by_status` → status card, `daily`/`monthly` → trend card, `monthly[].amount`
→ money card, `extra` → second breakdown. No other page code changes.
