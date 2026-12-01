"""
Closing a month (owner, Dec 2026): once a month's figures are checked and handed to the
accountant, an administrator closes it. After that nothing can SILENTLY change its money:

  * a change that would alter any closed month's figures for a booking is refused for staff;
  * an administrator can still make it, but only by giving a reason, and every such change is
    recorded in `month_adjustments` (month, booking, before, after, difference, who, why), so the
    month's closed figure plus its listed adjustments always explains its current figure.

The check compares the booking's money and nights in each closed month (from
utils.report_calc.booking_financials, the same calculation every report uses) before and after
the change.
"""
import calendar
import uuid
from datetime import date, datetime, timezone
from typing import Dict, List, Optional

from fastapi import HTTPException

from utils.report_calc import booking_financials, build_room_maps


def month_bounds(month_key: str):
    y, m = int(month_key[:4]), int(month_key[5:7])
    return date(y, m, 1), date(y, m, calendar.monthrange(y, m)[1])


def _months_of(bk: Optional[dict]) -> set:
    if not bk:
        return set()
    start = (bk.get("check_in_date") or "")[:10]
    end = max((bk.get("check_out_date") or "")[:10], (bk.get("actual_checkout_date") or "")[:10])
    if not start or not end:
        return set()
    out, y, m = set(), int(start[:4]), int(start[5:7])
    while f"{y}-{m:02d}" <= end[:7]:
        out.add(f"{y}-{m:02d}")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


async def closed_month_keys(db) -> set:
    return {d["month"] for d in await db.month_closes.find({}, {"_id": 0, "month": 1}).to_list(500)}


def _figures(bk: Optional[dict], settings: dict, room_maps: dict, month_key: str) -> Dict:
    if not bk or bk.get("status") not in ("confirmed", "checked_in", "checked_out"):
        return {"total": 0.0, "nights": 0}
    fin = booking_financials(bk, settings, *month_bounds(month_key), room_maps)
    return {"total": fin["total_amount"], "nights": sum(r["nights"] for r in fin["rooms"])}


async def guard(db, before: Optional[dict], after: Optional[dict], user: dict, reason: Optional[str], action: str):
    """Refuse (409) a change that alters a closed month, unless an administrator gives a reason,
    in which case record it. Call BEFORE writing."""
    closed = await closed_month_keys(db)
    touched = sorted((_months_of(before) | _months_of(after)) & closed)
    if not touched:
        return []
    settings = await db.app_settings.find_one({}, {"_id": 0}) or {}
    room_maps = build_room_maps(await db.rooms.find({}, {"_id": 0}).to_list(500))
    changes = []
    for mk in touched:
        a, b = _figures(before, settings, room_maps, mk), _figures(after, settings, room_maps, mk)
        if a != b:
            changes.append({"month": mk, "before": a, "after": b, "difference": round(b["total"] - a["total"], 2)})
    if not changes:
        return []
    bk = before or after
    reason = (reason or "").strip()
    if user.get("role") != "admin" or not reason:
        months = ", ".join(c["month"] for c in changes)
        raise HTTPException(status_code=409, detail={
            "code": "closed_month_locked", "months": [c["month"] for c in changes], "changes": changes,
            "message": (f"This would change {bk.get('booking_number')} in a closed month ({months}). "
                        + ("Give the reason to record it as an adjustment to that month."
                           if user.get("role") == "admin" else "Only an administrator can change a closed month.")),
        })
    now = datetime.now(timezone.utc).isoformat()
    for c in changes:
        await db.month_adjustments.insert_one({
            "id": str(uuid.uuid4()), "month": c["month"], "booking_id": bk.get("id"),
            "booking_number": bk.get("booking_number"), "action": action, "before": c["before"], "after": c["after"],
            "difference": c["difference"], "reason": reason, "by": user.get("username") or user.get("id"), "at": now,
        })
    return changes


async def list_months(db, reconcile) -> List[Dict]:
    """Each closed month: the figure it was closed at, its recorded adjustments, and today's figure
    (which must equal closed + adjustments)."""
    out = []
    for d in sorted(await db.month_closes.find({}, {"_id": 0}).to_list(500), key=lambda x: x["month"], reverse=True):
        adj = await db.month_adjustments.find({"month": d["month"]}, {"_id": 0}).to_list(2000)
        now = await reconcile(month=int(d["month"][5:7]), year=int(d["month"][:4]))
        current = now["totals"]["revenue"]["room_allotment"]
        expected = round(d["revenue"] + sum(a["difference"] for a in adj), 2)
        out.append({**d, "adjustments": adj, "current_revenue": current, "explained": abs(current - expected) < 0.5,
                    "unexplained_difference": round(current - expected, 2)})
    return out
