# Backend: Service health (required for the new admin page)

The admin now has a **Service health** page (sidebar, under Revenue). It shows
every outside service the platform depends on, whether it is working right now,
the last 24 hours hour by hour, and the latest error. When a service is down, the
sidebar gets a red badge and the Overview's **Needs attention** card lists it.

**The page needs a backend change.** Until `GET /admin/service-health` exists it
shows "Service health isn't live yet". No other frontend work is needed after
the endpoint ships: the page renders whatever services the response lists.

---

## 1. Record every outbound call (passive monitoring)

Most of the signal comes for free from the calls we already make. Wrap each
integration client so every request writes one row:

```sql
CREATE TABLE integration_events (
  id           BIGSERIAL PRIMARY KEY,
  service_key  TEXT        NOT NULL,     -- e.g. 'mpesa_stk', 'dojah'
  ok           BOOLEAN     NOT NULL,
  latency_ms   INTEGER,
  error_code   TEXT,                     -- provider code or HTTP status
  error_message TEXT,                    -- short, human-readable, no secrets
  reference    TEXT,                     -- booking id / checkout id / KYC ref
  source       TEXT        NOT NULL DEFAULT 'call',  -- 'call' | 'probe' | 'callback'
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON integration_events (service_key, created_at DESC);
```

- `ok = false` on: network error, timeout, HTTP 5xx, 401/403 from the provider
  (expired keys), and provider-level failures inside a 200 (e.g. M-Pesa
  `ResultCode != 0` caused by *the system*, not the user: insufficient funds or a
  user cancelling the STK prompt are **not** failures of the integration).
- Never store secrets, full card numbers, phone numbers in full, or ID numbers in
  `error_message` / `reference`.
- Keep 30 days; a nightly delete is enough.

## 2. Probes (active checks)

Passive data says nothing when traffic is quiet. Every 5 minutes (cron/worker),
run a cheap, side-effect-free check per service and record it with
`source = 'probe'`:

| key | name | provider | category | probe |
|---|---|---|---|---|
| `card_payments` | Card payments | Paystack | payments | `GET /balance` or verify-key call |
| `mpesa_stk` | M-Pesa STK Push | Safaricom Daraja | payments | fetch OAuth token |
| `mpesa_b2c` | M-Pesa payouts (B2C) | Safaricom Daraja | payments | fetch OAuth token + account balance query |
| `mpesa_callbacks` | M-Pesa callbacks | Safaricom Daraja | payments | *no probe* — `down` if STK pushes were sent in the last hour but **no** callback arrived in 30 min |
| `dojah` | Identity verification | Dojah | identity | `GET /api/v1/balance` (also warn when wallet balance is low) |
| `peleza` | Background checks | Peleza | identity | auth/token or status endpoint |
| `sms` | SMS | (our SMS gateway) | messaging | balance / account endpoint |
| `email` | Email | Resend | messaging | `GET /domains` (verified domain still verified) |
| `push` | Push notifications | (FCM / Expo) | messaging | *passive only* |
| `stellar` | Stellar network | Horizon | infrastructure | `GET /` on Horizon, check `history_latest_ledger` is recent |
| `storage` | File storage | (S3 / Cloudinary) | infrastructure | HEAD on a known object |

Add or drop rows freely; the page has no hard-coded list. A service whose
credentials are missing from the environment is `not_configured` (don't probe it).

## 3. `GET /admin/service-health`

Any signed-in admin. Computed from `integration_events` (cache for ~30 s).

```json
{
  "checked_at": "2026-12-06T09:41:00Z",
  "services": [
    {
      "key": "mpesa_stk",
      "name": "M-Pesa STK Push",
      "provider": "Safaricom Daraja",
      "purpose": "Clients paying for bookings",
      "category": "payments",
      "status": "degraded",
      "detail": "12% of payment prompts failed in the last hour.",
      "success_rate_24h": 0.962,
      "calls_24h": 412,
      "failures_24h": 16,
      "latency_ms_p50": 820,
      "last_success_at": "2026-12-06T09:40:12Z",
      "last_failure_at": "2026-12-06T09:38:51Z",
      "last_checked_at": "2026-12-06T09:40:00Z",
      "last_error": {
        "at": "2026-12-06T09:38:51Z",
        "message": "Request timed out after 30s",
        "code": "504",
        "reference": "ws_CO_061220260938"
      },
      "recent_failures": [
        { "at": "2026-12-06T09:38:51Z", "message": "Request timed out after 30s", "reference": "ws_CO_061220260938" }
      ],
      "hourly": [
        { "hour": "2026-12-05T10:00:00Z", "ok": 18, "failed": 0 }
      ],
      "can_check": true
    }
  ]
}
```

- `status`: `operational` | `degraded` | `down` | `not_configured` | `unknown`
  (`unknown` = no calls and no probe in the last hour).
- `category`: `payments` | `identity` | `messaging` | `infrastructure` (others are
  shown under their own heading).
- `detail`: one plain sentence explaining a non-operational status. Optional.
- `hourly`: exactly 24 entries, oldest first, ending with the current hour,
  zero-filled.
- `recent_failures`: newest first, at most 5.
- `can_check: false` hides the "Check now" button (e.g. `mpesa_callbacks`).

### Status rules (suggested)

Evaluate over the last 60 minutes, probes and calls together:

- **down**: the last probe failed, or the last 5 calls all failed, or (for
  `mpesa_callbacks`) the callback rule above trips.
- **degraded**: failure rate > 5 %, or p50 latency > 3× its 7-day median, or a
  balance-type probe reports low funds (Dojah wallet, SMS credit, B2C float).
- **operational**: otherwise, with at least one success in the window.

## 4. `POST /admin/service-health/{key}/check`

Runs that service's probe now, records it, and returns the same service object
as above (so the card updates in place). `404` for an unknown key. Rate-limit to
once per 30 s per key.

## 5. Optional: alert on change

When a service changes to `down`, post to the team channel / email the
super admins once (and again on recovery). Not needed for the page itself.
