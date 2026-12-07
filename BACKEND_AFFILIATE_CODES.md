# Backend: pre-filled affiliate codes

When an admin clicks **Approve** on an affiliate application, the "Affiliate
code" box now opens already filled with a code the backend picked. The admin
can keep it or type another. Until the backend supports this, the box opens
blank and the approve endpoint generates the code, as it does today.

## What the frontend uses (either is enough)

1. **Preferred:** `GET /admin/affiliates/applications/{id}/suggested-code`

   ```json
   { "code": "AKEVIN24" }
   ```

   - Returns a code that is **free right now**: not held by another affiliate
     (approved, rejected or deactivated, since their codes stay reserved), and
     not clashing with any existing promo/referral code.
   - If the applicant already has a code (approved before, then deactivated),
     return that code.
   - Do not reserve it on this call; the code is only claimed on approve.
   - `404` for an unknown application. Any signed-in admin who can approve.

2. **Or:** add `suggested_code` to each application in
   `GET /admin/affiliates/applications` and
   `GET /admin/affiliates/applications/{id}` (same rules as above).

## Code format

Same as today's generator: `A` + first name (letters only, upper case, up to 8)
+ 2 digits, e.g. `AKEVIN24`. 4 to 15 characters, `^A[A-Z0-9]{3,14}$`. If taken,
try other digits; fall back to 3 digits or random letters.

## Approve (unchanged)

`POST /admin/affiliates/applications/{id}/approve` with `{ code, note, notify }`.
The admin may have edited the suggestion, so keep validating `code` and return
`409` if someone claimed it in the meantime. `code: null` still means
"generate one".
