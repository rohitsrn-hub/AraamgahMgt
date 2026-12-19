"""
Shared report calculation logic — single source of truth for financial reports.

Every report endpoint (room-allotment, guest-details, room-occupancy, monthly)
must derive booking inclusion, nights, and money from these helpers. The four
reports previously recomputed these independently and drifted apart (extra-bed
charges dropped, month-boundary bookings excluded, booking-nights vs room-nights
mixed within one report). Keeping the logic here makes divergence impossible.

Conventions (applied identically in all reports):
- A booking belongs to period P iff it has nights OR billed nights inside P
  (see below — these can differ for one specific case).
- Effective stay = check_in_date .. actual_checkout_date (when checked out and
  recorded) or planned check_out_date otherwise. Physical occupancy — what
  vacancy/occupancy% uses — always follows this.
- Statuses counted: confirmed, checked_in, checked_out. Cancelled never counts.
- Money = per-room (room_rent + license_fee) x billed-nights-in-period
          + the extra-bed charge settled at check-out (see below).
- Extra beds are charged ONLY at check-out, for the beds and exact days
  actually used (owner ruling, Nov 2026) and counted in whichever period
  contains the actual check-out date. A bed noted at check-in (`extra_beds`)
  is information only and is never revenue: it used to be counted as
  beds x Rs 75 x nights, which overstated revenue for guests who never took
  one and counted it twice for those who did and were then charged at
  check-out.
  Rates come from the room's own category (a Cat II room in a mixed booking is
  billed at Cat II, not at the booking's "first" category).
- billed-nights-in-period is identical to nights-in-period, EXCEPT for a
  checked-out booking with charge_reason "early_checkout_not_informed": that
  is billed for its full ORIGINALLY BOOKED nights as a penalty (owner/
  accountant ruling, 2026-09) even though the room is vacated — and correctly
  reported as vacant — from the real departure onward. Occupancy and money
  are deliberately two different numbers in that one case; everywhere else
  they're identical.
- Nights (of either kind) are clipped to the report period, so a booking
  spanning a month boundary contributes each night to exactly one month (no
  double counting) — including a penalty's nights, split by the ORIGINAL
  planned dates the same way a normal stay's nights are.
"""
from datetime import date, timedelta
from typing import Optional

EXTRA_BED_RATE = 75.0

REPORT_STATUSES = ["confirmed", "checked_in", "checked_out"]


def report_booking_query(start_date: str, end_date: str) -> dict:
    """Mongo filter selecting every booking with >= 1 night overlapping the period.

    Matches on planned dates OR actual checkout so overstays (actual checkout
    after planned) and early departures are both caught; zero-night bookings
    that slip through are dropped later by nights_in_period() == 0.
    """
    return {
        "status": {"$in": REPORT_STATUSES},
        "check_in_date": {"$lte": end_date},
        "$or": [
            {"check_out_date": {"$gt": start_date}},
            {"actual_checkout_date": {"$gt": start_date}},
        ],
    }


def _parse_date(value: str) -> Optional[date]:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value).split("T")[0])
    except (ValueError, TypeError):
        return None


def effective_stay(bk: dict):
    """Return (check_in, check_out) as dates. Uses the recorded actual checkout
    for checked-out bookings (early departures and overstays bill actual nights)."""
    checkin = _parse_date(bk.get("check_in_date"))
    checkout = None
    if bk.get("status") == "checked_out":
        checkout = _parse_date(bk.get("actual_checkout_date"))
    if checkout is None:
        checkout = _parse_date(bk.get("check_out_date"))
    return checkin, checkout


def _clip_nights(checkin: Optional[date], checkout: Optional[date],
                  period_start: date, period_end: date) -> int:
    if checkin is None or checkout is None:
        return 0
    eff_in = max(checkin, period_start)
    eff_out = min(checkout, period_end + timedelta(days=1))
    return max(0, (eff_out - eff_in).days)


def nights_in_period(bk: dict, period_start: date, period_end: date) -> int:
    """PHYSICAL nights of this booking's effective stay that fall within
    [start, end] (inclusive dates; a 'night' is the night starting on that
    date). This is what occupancy/vacancy must use — see billing_nights_in_period
    for the (usually identical) money-only version."""
    checkin, checkout = effective_stay(bk)
    return _clip_nights(checkin, checkout, period_start, period_end)


def billing_stay(bk: dict):
    """(check_in, check_out) of the window this booking is CHARGED for.
    Identical to effective_stay() for every booking except one deliberate
    case: a checked-out booking whose early checkout was not informed in
    advance is billed for its full ORIGINALLY BOOKED nights as a penalty
    (owner/accountant ruling), so its billing window runs to the ORIGINAL
    planned check_out_date rather than the real departure.

    Owner, Dec 2026: there is no longer such a penalty — check-out now bills the nights stayed
    ("early_checkout"). This branch only keeps bills ALREADY made under the old rule as they
    were stored, so no past month moves; named ones are fixed through approved corrections."""
    if bk.get("status") == "checked_out" and bk.get("charge_reason") == "early_checkout_not_informed":
        return _parse_date(bk.get("check_in_date")), _parse_date(bk.get("check_out_date"))
    return effective_stay(bk)


def billing_nights_in_period(bk: dict, period_start: date, period_end: date) -> int:
    """Nights to CHARGE for, inside the period. Identical to nights_in_period()
    for every booking except one deliberate case: a checked-out booking whose
    early checkout was not informed in advance bills for its full ORIGINALLY
    BOOKED nights as a penalty (owner/accountant ruling), even though the room
    is vacated — and correctly shown as vacant in occupancy — from the real
    departure onward. The penalty is split across a month boundary using the
    ORIGINAL planned check_out_date, the same way a normal stay's nights are."""
    checkin, checkout = billing_stay(bk)
    return _clip_nights(checkin, checkout, period_start, period_end)


def build_room_maps(all_rooms: list) -> dict:
    """Lookups for resolving a booking's rooms, shared by all reports."""
    return {
        "by_number": {r["room_number"]: r["category"] for r in all_rooms},
        "id_to_number": {r["id"]: r["room_number"] for r in all_rooms},
        "id_to_category": {r["id"]: r["category"] for r in all_rooms},
    }


def resolve_rooms(bk: dict, room_maps: dict) -> list:
    """Return [(room_number, category), ...] for every room in this booking.

    Resolution chain: room_numbers/room_categories -> singular room_number ->
    room_ids looked up against the current rooms collection. Every report uses
    this same chain so a multi-room booking appears under every room it
    occupies in every report.
    """
    by_number = room_maps["by_number"]
    room_nums = list(bk.get("room_numbers", []) or [])
    room_cats = list(bk.get("room_categories", []) or [])

    if not room_nums and bk.get("room_number"):
        room_nums = [bk["room_number"]]
        room_cats = [bk.get("room_category", by_number.get(bk["room_number"], "Cat I"))]

    if not room_nums:
        ids = bk.get("room_ids", []) or []
        if not ids and bk.get("room_id"):
            ids = [bk["room_id"]]
        for rid in ids:
            rn = room_maps["id_to_number"].get(rid)
            if rn:
                room_nums.append(rn)
                room_cats.append(room_maps["id_to_category"].get(rid, by_number.get(rn, "Cat I")))

    if not room_nums:
        return []

    while len(room_cats) < len(room_nums):
        room_cats.append(by_number.get(room_nums[len(room_cats)], "Cat I"))

    return list(zip(room_nums, room_cats[: len(room_nums)]))


RATE_FIELDS = (
    "cat_i_room_rent", "cat_i_license_fee",
    "cat_ii_room_rent", "cat_ii_license_fee",
    "non_org_room_rent", "non_org_license_fee",
)


def effective_rate_settings(settings: dict, check_in_date) -> dict:
    """Resolve the rate fields that apply to a booking, by its check-in date.

    Rates are locked in per booking by check-in date, not split night-by-night
    across a rate change — a stay that spans a rate revision bills entirely at
    whichever rate was in effect on the date the booking is/was dated to check
    in (owner-confirmed policy, for the Aug 2026 rate revision: a booking
    reserved for a date on/after the new rate's effective_date bills at the
    new rate in full, even if made before that date; a stay already checked
    in before it keeps the old rate for its whole stay, including an Extend).

    settings' flat cat_i_room_rent/... fields are the base/current rate. Each
    entry in settings["rate_history"] (added via Settings > Rate Schedule)
    carries an effective_date and overrides some or all of those fields for
    any check-in on or after that date. Entries are applied oldest-first so
    the latest one that already applies to this check_in_date wins.
    """
    # Only copy fields settings actually has — a field missing here must stay
    # missing, not become an explicit None, so rate_components()'s own
    # .get(key, default) fallback still applies. dict.get(key, default) only
    # uses default when the key is ABSENT; a key present with value None
    # would silently defeat every hardcoded fallback (470/385/etc.) below.
    resolved = {k: settings[k] for k in RATE_FIELDS if settings.get(k) is not None}
    ci = check_in_date if isinstance(check_in_date, date) else _parse_date(check_in_date)
    if ci is None:
        return resolved

    history = [h for h in (settings.get("rate_history") or []) if _parse_date(h.get("effective_date"))]
    history.sort(key=lambda h: _parse_date(h["effective_date"]))
    for h in history:
        if _parse_date(h["effective_date"]) <= ci:
            for k in RATE_FIELDS:
                if h.get(k) is not None:
                    resolved[k] = h[k]
    return resolved


def rate_components(settings: dict, is_org: bool, category: str, check_in_date):
    """(room_rent, license_fee) per night for one room, resolved for the
    booking's own check_in_date (required — see effective_rate_settings).
    No default: every caller must be explicit about which booking's rate
    this is, so a future rate change can't silently apply to the wrong
    booking because a call site forgot to pass a date."""
    r = effective_rate_settings(settings, check_in_date)
    if not is_org:
        return (
            r.get("non_org_room_rent", 570),
            r.get("non_org_license_fee", 30),
        )
    if category == "Cat I":
        return (
            r.get("cat_i_room_rent", 470),
            r.get("cat_i_license_fee", 30),
        )
    return (
        r.get("cat_ii_room_rent", 385),
        r.get("cat_ii_license_fee", 15),
    )


def extra_bed_night_amounts(bk: dict) -> list:
    """[(night_date, amount)] for the extra-bed charge settled at check-out, so each bed-night
    counts in the month of THAT night, exactly like a room night (owner, Dec 2026). A stay that
    checks out on the 1st puts all its bed-nights in the old month; a stay running to the 2nd
    puts the night of the 1st in the new month.

    The nights are the ones recorded at check-out (extra_bed_nights: [{date, beds}]); for older
    bookings without them, the LAST `extra_bed_days` nights of the actual stay. The amounts always
    add up exactly to the stored extra_bed_charge_checkout (any difference is put on the last
    bed-night), so the money is never changed, only dated."""
    charge = float(bk.get("extra_bed_charge_checkout") or 0)
    if bk.get("status") != "checked_out" or charge == 0:
        return []
    checkin, checkout = effective_stay(bk)
    out = []
    recorded = bk.get("extra_bed_nights") or []
    if recorded:
        for e in recorded:
            d = _parse_date(e.get("date"))
            if d:
                out.append((d, int(e.get("beds") or 0) * EXTRA_BED_RATE))
    elif checkin and checkout and checkout > checkin:
        beds = int(bk.get("extra_beds_checkout") or 0)
        days = min(int(bk.get("extra_bed_days") or 0), (checkout - checkin).days)
        out = [(checkout - timedelta(days=i), beds * EXTRA_BED_RATE) for i in range(days, 0, -1)] if beds > 0 else []
    rest = round(charge - sum(a for _, a in out), 2)
    if rest:
        if out:
            anchor = max(d for d, _ in out)
        elif checkin and checkout and checkout > checkin:
            anchor = checkout - timedelta(days=1)
        else:
            anchor = checkout or checkin
        if anchor:
            out.append((anchor, rest))
    return out


def booking_room_rate(bk: dict, settings: dict, is_org: bool, category: str):
    """(room_rent, license_fee) per night for one room of THIS booking: a special
    (negotiated) rate set on the booking by an administrator wins over the normal
    rate card (owner, Nov 2026: bulk bookings are given special rates). Shape:
    bk["special_rates"] = {"Cat I": {"room_rent": 470, "license_fee": 30}, ...};
    a category not listed uses the normal rate."""
    sr = (bk.get("special_rates") or {}).get(category)
    if sr:
        return float(sr.get("room_rent") or 0), float(sr.get("license_fee") or 0)
    return rate_components(settings, is_org, category, bk.get("check_in_date"))


def _room_charge_categories(bk: dict) -> dict:
    """{room_number: charge_category} for any room with an explicit per-room
    billing override in room_guest_mapping. A room can be billed at the
    Non-Org rate regardless of the booking's overall is_org flag (a real,
    deliberate feature exercised at check-in/checkout — see check_in() and
    check_out() in server.py, which this must match exactly). Evidence case
    BK0754: booking is_org=True but its one room was charged Non-Org, which
    every report had always billed at the Org rate instead — report_calc
    never read room_guest_mapping at all until now."""
    overrides = {}
    for room in bk.get("room_guest_mapping") or []:
        rn = room.get("room_number")
        cc = room.get("charge_category")
        if rn and cc:
            overrides[rn] = cc
    return overrides


def _segment_room_nights(bk: dict, period_start: date, period_end: date, room_maps: dict) -> dict:
    """For segmented (mix & match) bookings:
    {room_number: (physical_nights, billed_nights, category)} inside the period.

    A segment is one planned night in one set of rooms. It only counts as
    PHYSICALLY occupied if that night falls inside the booking's effective
    stay, and only counts as BILLED if it falls inside its billing window —
    the same two windows the non-segmented path uses. Before the Nov 2026
    audit this counted every planned segment unconditionally, so a segmented
    booking that left early kept occupying, and being billed for, nights
    after its real departure (and an uninformed early checkout couldn't show
    its rooms as vacant while still billing the penalty). Segments dated
    outside the booking's own dates altogether (left behind by a date
    change) are ignored for the same reason."""
    phys_in, phys_out = effective_stay(bk)
    bill_in, bill_out = billing_stay(bk)
    per_room = {}
    for seg in bk.get("room_segments") or []:
        night_dt = _parse_date(seg.get("night_date"))
        if night_dt is None or not (period_start <= night_dt <= period_end):
            continue
        physical = bool(phys_in and phys_out and phys_in <= night_dt < phys_out)
        billed = bool(bill_in and bill_out and bill_in <= night_dt < bill_out)
        if not (physical or billed):
            continue
        for room_data in seg.get("rooms", []):
            rn = room_data.get("room_number")
            if not rn:
                continue
            cat = room_data.get("category") or room_maps["by_number"].get(rn, "Cat I")
            nights, billed_nights, _ = per_room.get(rn, (0, 0, cat))
            per_room[rn] = (nights + (1 if physical else 0), billed_nights + (1 if billed else 0), cat)
    return per_room


def booking_financials(bk: dict, settings: dict, period_start: date, period_end: date,
                       room_maps: dict) -> dict:
    """The one calculation every report must use for a booking's money.

    Returns:
        nights            booking-level PHYSICAL nights inside the period —
                          what occupancy/vacancy must use.
        billed_nights     booking-level nights CHARGED for inside the period.
                          Equal to nights for every booking except an
                          uninformed early checkout, which is billed for its
                          full original term as a penalty even though the
                          room is (correctly) vacant from the real departure
                          onward — see billing_nights_in_period().
        rooms             [{room_number, category, nights, billed_nights,
                            rate_per_night, room_rent, license_fee, revenue,
                            is_org}]
                          revenue includes this room's share of money;
                          the extra-bed charge is carried on the first room so
                          per-room revenues always sum to total_amount.
                          is_org is the booking's is_org UNLESS this room has
                          its own charge_category override in
                          room_guest_mapping — callers bucketing money by
                          Org/Non-Org (e.g. the monthly category tables) must
                          use this, not the booking-level is_org, or an
                          overridden room lands in the wrong bucket even
                          though its money is now correct.
        room_rent         sum of room-rent across rooms (billed_nights basis)
        license_fee       sum of license fees across rooms (billed_nights basis)
        extra_bed_charge  the extra-bed charge settled at checkout
                          (extra_bed_charge_checkout = beds x days used x
                          EXTRA_BED_RATE — a flat amount with no stored date
                          range, so counted entirely in whichever period
                          contains the actual checkout date, the one date
                          it's really tied to). Unaffected by billed_nights.
        total_amount      room_rent + license_fee + extra_bed_charge
    """
    is_org = bk.get("is_org", False)
    nights = nights_in_period(bk, period_start, period_end)
    billed_nights = billing_nights_in_period(bk, period_start, period_end)
    charge_categories = _room_charge_categories(bk)

    # Each bed-night counts in the month of that night (see extra_bed_night_amounts).
    checkout_extra_bed_charge = round(sum(a for d, a in extra_bed_night_amounts(bk) if period_start <= d <= period_end), 2)

    rooms_out = []
    room_rent_total = 0.0
    license_total = 0.0

    if bk.get("room_segments"):
        seg_rooms = _segment_room_nights(bk, period_start, period_end, room_maps)
        for rn, (rm_nights, rm_billed, cat) in seg_rooms.items():
            # Same per-room override rule as the non-segmented branch below.
            charge_category = charge_categories.get(rn)
            is_org_room = is_org if charge_category is None else (charge_category != "Non-Org")
            rent, lf = booking_room_rate(bk, settings, is_org_room, cat)
            rooms_out.append({
                "room_number": rn, "category": cat, "nights": rm_nights, "billed_nights": rm_billed,
                "rate_per_night": rent + lf, "is_org": is_org_room,
                "room_rent": rent * rm_billed, "license_fee": lf * rm_billed,
            })
            room_rent_total += rent * rm_billed
            license_total += lf * rm_billed
        # A checkout-added extra bed can fall in a period with no segment
        # nights at all (same-day checkout on the 1st of a month). The money
        # is carried on rooms[0], so the booking needs at least one room row
        # or that charge would vanish from this period.
        if not rooms_out and checkout_extra_bed_charge > 0:
            for rn, cat in resolve_rooms(bk, room_maps)[:1]:
                rent, lf = booking_room_rate(bk, settings, is_org, cat)
                rooms_out.append({
                    "room_number": rn, "category": cat, "nights": 0, "billed_nights": 0,
                    "rate_per_night": rent + lf, "is_org": is_org,
                    "room_rent": 0.0, "license_fee": 0.0,
                })
    else:
        # OR, not AND: an uninformed early checkout can have zero physical
        # nights left in a period (room already vacant) while still owing
        # penalty nights, or a checkout-added extra bed, there — that booking
        # must still appear with rooms, or that revenue silently drops out of
        # this period entirely.
        if nights > 0 or billed_nights > 0 or checkout_extra_bed_charge > 0:
            for rn, cat in resolve_rooms(bk, room_maps):
                charge_category = charge_categories.get(rn)
                is_org_room = is_org if charge_category is None else (charge_category != "Non-Org")
                rent, lf = booking_room_rate(bk, settings, is_org_room, cat)
                rooms_out.append({
                    "room_number": rn, "category": cat, "nights": nights, "billed_nights": billed_nights,
                    "rate_per_night": rent + lf, "is_org": is_org_room,
                    "room_rent": rent * billed_nights, "license_fee": lf * billed_nights,
                })
                room_rent_total += rent * billed_nights
                license_total += lf * billed_nights

    extra_bed_charge = checkout_extra_bed_charge

    for i, room in enumerate(rooms_out):
        room["revenue"] = round(
            room["room_rent"] + room["license_fee"] + (extra_bed_charge if i == 0 else 0.0), 2
        )

    return {
        "nights": nights,
        "billed_nights": billed_nights,
        "rooms": rooms_out,
        "room_rent": round(room_rent_total, 2),
        "license_fee": round(license_total, 2),
        "extra_bed_charge": round(extra_bed_charge, 2),
        "total_amount": round(room_rent_total + license_total + extra_bed_charge, 2),
    }


def stay_charges(bk: dict, settings: dict, room_maps: dict, charged_nights: Optional[int] = None) -> dict:
    """Room rent + licence fee for this booking's ROOMS, for the first
    `charged_nights` nights from its check-in date (default: its full planned
    stay) — the price check-in, check-out and stay-extension must all charge.

    This is booking_financials() asked one specific question, so the amount a
    guest is actually billed can't drift from what every report later says
    was billed: same room resolution, same per-room Non-Org override, same
    check-in-date rate, same per-night handling of mix & match segments.
    Those three call sites each used to carry their own copy of that
    arithmetic and each had drifted (check-in billed a mix & match stay for
    every room on every night; check-out's fallback divided a pre-extension
    total by post-extension nights; extension ignored the per-room override).

    Deliberately ignores status, the actual departure date and extra beds —
    the caller decides how many nights to charge and adds extra beds itself.

    Returns {"room_rent", "license_fee", "total", "rooms"}.
    """
    checkin = _parse_date(bk.get("check_in_date"))
    checkout = _parse_date(bk.get("check_out_date"))
    if checkin is None or checkout is None:
        return {"room_rent": 0.0, "license_fee": 0.0, "total": 0.0, "rooms": []}
    if charged_nights is not None:
        checkout = checkin + timedelta(days=max(0, int(charged_nights)))
    if checkout <= checkin:
        return {"room_rent": 0.0, "license_fee": 0.0, "total": 0.0, "rooms": []}

    probe = dict(bk)
    probe.update({
        "status": "confirmed",
        "check_out_date": checkout.isoformat(),
        "extra_beds": 0,
        "extra_bed_charge_checkout": 0,
    })
    fin = booking_financials(probe, settings, checkin, checkout - timedelta(days=1), room_maps)
    return {
        "room_rent": fin["room_rent"],
        "license_fee": fin["license_fee"],
        "total": round(fin["room_rent"] + fin["license_fee"], 2),
        "rooms": fin["rooms"],
    }


DEFAULT_CANCELLATION_POLICY = [
    {"hours_before": 96, "charge_percent": 0},
    {"hours_before": 48, "charge_percent": 50},
    {"hours_before": 0, "charge_percent": 100},
]


def cancellation_refund(advance_paid, hours_until_checkin: float, policy: Optional[list] = None) -> dict:
    """Refund owed when a booking is cancelled `hours_until_checkin` hours
    before its check-in moment, under the configured cancellation slabs.

    Each slab is {"hours_before" (or legacy "days_before"), "charge_percent"}:
    the slab with the LARGEST threshold the cancellation still clears applies.
    Cancelling after check-in time (negative hours) clears no slab and is
    charged in full. The refund can never exceed the advance actually paid
    nor go below zero, whatever the slabs say.

    Lives here, with the rest of the money rules, so the "how much will be
    refunded?" preview and the cancellation itself can't use two different
    calculations.
    """
    slabs = policy if policy else DEFAULT_CANCELLATION_POLICY

    def threshold(slab: dict) -> float:
        if slab.get("hours_before") is not None:
            return float(slab["hours_before"])
        return float(slab.get("days_before", 0) or 0) * 24

    charge_percent = 100.0
    for slab in sorted(slabs, key=threshold, reverse=True):
        if hours_until_checkin >= threshold(slab):
            charge_percent = float(slab.get("charge_percent", 100))
            break
    charge_percent = min(100.0, max(0.0, charge_percent))

    advance = max(0.0, float(advance_paid or 0))
    cancellation_charge = round(advance * charge_percent / 100, 2)
    return {
        "charge_percent": charge_percent,
        "cancellation_charge": cancellation_charge,
        "refund_amount": round(max(0.0, advance - cancellation_charge), 2),
    }
