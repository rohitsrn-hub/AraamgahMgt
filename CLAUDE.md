# SARAI — Araamgah (Guesthouse) Management System

Booking, billing and reporting app for ONE guesthouse in Shillong.
**In live daily use. Every push deploys to production** — staff use the
Vercel site the same day. Never push half-done work.

## Session memory
- Running history file: `memory/HISTORY.md`. Read it at session start;
  append a dated 2–3 line entry after every completed feature or fix.

## Stack and layout
- Backend: FastAPI + MongoDB (async/motor). Almost everything lives in one
  big `backend/server.py` (~4,400 lines); shared helpers in `backend/utils/`.
- Frontend: React 18 (CRA + CRACO), Tailwind + Radix (shadcn-style `ui/`),
  phosphor icons, sonner toasts. Package manager is yarn, not npm.
- Main page by far: `frontend/src/pages/Bookings.jsx` (booking → check-in →
  check-out flows). Reports UI: `frontend/src/pages/reports/*`.

## Commands
- Backend tests: `cd backend && pip install -r requirements.txt -r requirements-dev.txt && python3 -m pytest tests/`
  — everything runs in-process against an in-memory database (`tests/inprocess.py`);
  no server or MongoDB needed. The 15 old live-server tests are retired in
  `tests/legacy_live_server/` and skipped.
- Local run: `./start-local.sh` (or `start-local.bat` on Windows).
- New Python dependency → add to `backend/requirements.txt` in the same
  commit, or the deployed backend crashes on that endpoint.

## Deployment (unusual — read this)
- Vercel (frontend) and Render (backend) deploy from the CURRENT WORKING
  BRANCH (`claude/debug-rates-setup-flicker-Vnopx`), not main. `render.yaml`
  saying `branch: main` is stale; the dashboards hold the real config.
- Push commits as work completes; never merge to main (owner merges via
  GitHub website if ever needed).

## Money rules (the #1 source of past bugs)
- Every rupee in every report must come from `backend/utils/report_calc.py`
  (`booking_financials`, `nights_in_period`, `report_booking_query`).
  Never recompute rates, nights or totals inline — four reports once drifted
  apart exactly this way and broke real-world accounting.
- After changing anything report-related, check
  `GET /api/reports/reconcile?month=&year=` returns `consistent: true`.

## Billing rulings (owner, Nov 2026 — not open questions)
- **Extra beds** are charged ONLY at check-out: beds used x exact days used x
  Rs 75. A bed noted at check-in is information and is never billed or
  counted as revenue. Each bed-NIGHT counts in the month of that night, like a
  room night (owner, Dec 2026): check-out records `extra_bed_nights` [{date, beds}]
  (default the last N nights; `extra_bed_from` sets the first); older bookings use
  the last `extra_bed_days` nights (`report_calc.extra_bed_night_amounts`).
- **Late check-out** is billed for the nights actually stayed, to the check-out
  date entered. A check-out 2+ nights after the booked date is refused
  until the user confirms (`confirm_late`), and the Bookings page lists guests still
  checked in past their check-out date (`GET /bookings/overdue-checkout`).
- **Early check-out** is billed for the nights actually stayed. There is NO
  early-departure penalty (owner, Dec 2026; `charge_reason` "early_checkout").
  Bookings checked out earlier under the old penalty ("early_checkout_not_informed")
  keep their stored bill in reports (`report_calc.billing_stay`) so past months don't
  move; named ones are fixed by corrections. Check-in asks staff to confirm
  every room billed at the Non-Org rate.
- **Check-out payment** must equal the balance due; a different amount is refused
  until staff confirm and give a reason (`confirm_payment_difference`,
  `payment_difference_reason`, stored on the booking).
- **Two records of cash** exist: the booking's `advance_paid`/`final_payment` and the
  `payments` log (what Dashboard Net Revenue counts). Anything that changes one must
  change the other; the Audit check lists bookings where they differ (`cash_log_differs`).
- **Special rate** (owner, Nov 2026): an administrator may set a negotiated per-night
  rate on a booking (`POST /bookings/{id}/special-rate`, stored as `special_rates`
  {category: {room_rent, license_fee}} + `special_rate_reason`). `report_calc.booking_room_rate`
  applies it, so every bill and report follows. New bookings saved as Non-Org need a confirm.
- The check-out screen shows the SERVER's bill (`GET /bookings/{id}/checkout-quote`,
  the same function `check_out` stores). Never re-add client-side bill maths.
- **Audit page** (menu "Audit", every role; `pages/Audit.jsx`, `GET /reports/audit?month=`,
  `services/audit_view.py`): checklist of checks + plain-language issue cards; staff/admin record a
  decision per issue (`POST /reports/audit/review`, `audit_reviews`); admin closes the month there.
  Default = the previous closed month; an earlier month opens as a read-only HISTORICAL audit
  (owner ruling). `GET /reports/audit-check` keeps the raw output (admin).
- **Closed months** (owner, Dec 2026): an administrator closes a checked month (Reports page;
  `POST /admin/months/close`, refused if the four reports disagree). Any change that would alter
  a closed month's money is refused (409 `closed_month_locked`) unless an administrator gives a
  reason (header `X-Closed-Month-Reason`, prompted by the axios interceptor in `App.js`); it is
  then recorded in `month_adjustments`. `services/month_close.guard()` is called before the write
  in check-out, cancel, amend, special rate, close-stale, delete and data corrections. Any new
  endpoint that changes booking money must call it too.
- **Bill numbers** are issued by the app at check-out (and close-stale), after the check-out
  succeeds: atomic counter `counters/bill_number`, never reused; an administrator may set the
  first number once (`POST /admin/bill-numbers/start`). Audit check reports gaps/duplicates.
- **Daily cash close** (Dashboard, "Today's cash" card below Today's & Upcoming Bookings;
  `components/DailyCashCard.jsx`; staff and administrators): `GET /reports/daily-cash?day=` lists the payments
  log by mode for an IST day; `POST /reports/daily-cash/close` records the count, and a
  difference needs a note (`daily_closes`).
- **Org card seen?** must be answered Yes/No for every family member of an Org booking at
  check-in (server refuses `has_org_card: null`); it sets the room's Org/Non-Org rate.
- **Dashboard Net Revenue** = cash received in the IST month (advances +
  payments at check-out) minus refunds paid. Each payment counts once.
- A guest who has **checked in cannot be cancelled** (use Check Out; a
  check-in made by mistake is undone by an administrator deleting the
  booking). Renaming a room or changing its category/floor is admin-only.

- **User handbook** (`frontend/src/pages/Handbook.jsx`, menu "Handbook", every role): when a
  rule above changes, update the handbook in the same commit.

## Hard data rules
- NEVER store or digitize: military rank, Army/service number, unit, or any
  service data. These are paper-only by policy (see the Org Data Form PDF).
  Guests are classified only as `is_org` (bool) + `org_color`.
- Old field names are banned in new code: `guest_rank`, `def_civ_*`,
  `jco`/`or` report keys. Use `non_org_*` and `org_cat_i`/`org_cat_ii`.
- Live production DB: any migration or bulk data change needs the owner's
  explicit go-ahead first, plus a stated rollback path. The pattern for a
  approved correction to specific live records is `services/corrections_service.py`:
  named records only, preview first, per-record guards, a full backup before,
  originals saved in `data_corrections`, and an Undo. (Admin buttons on the
  Reports page.)

## Deliberate design choices (not bugs — do not "fix")
- **Overstay**: a guest still checked in past their planned checkout date
  does NOT block that room from a new booking. Owner ruling: an overstay
  almost always means staff delayed processing the checkout, not that the
  guest is still there — an Extend action is the correct path if they
  genuinely stayed longer. Do not add auto-blocking logic here.
- **Early check-in**: staff can check a guest in before the booked
  check-in date, with no date restriction. Owner ruling: this is normal —
  covers early walk-ins and same-day timing requests. Do not add a
  date-order validation that blocks this. How it works (owner-chosen, Nov
  2026): check-in moves the booking's check-in date to today, the extra
  night(s) are billed (rate in force on the new date), and the room must be
  free for them — if another booking holds it, check-in is refused with a
  message naming that booking (staff change the room first). The server
  requires `allow_early_arrival: true`, which the check-in screen sends after
  showing an early-arrival notice. The original date is kept in
  `original_check_in_date`.

## Conventions
- Frontend API calls: always `${API}` (imported from `App.js`); a relative
  `/api/...` hits the Vercel domain and returns 405.
- PDF generators in `pdfUtils.js` return `{ blobUrl, filename }` and never
  auto-click downloads; callers decide via
  `showPDFNotification(result, title, autoDownload)`.
- Dates shown to users: dd/MM/yyyy. Amounts: `fmtINR` (Indian digit
  grouping). Guesthouse timezone is IST.
- New documentation goes in `docs/`. The ~30 legacy .md files in the root
  stay where they are (the README links to them).
