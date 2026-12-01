"""
Closing a month freezes its figures: later changes that would alter it are refused for staff,
and an administrator can make them only with a reason, which is recorded as an adjustment.
"""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from inprocess import api, server  # noqa: F401
from test_audit_endpoints import booking, checkin

HDR = "X-Closed-Month-Reason"


@pytest.fixture(autouse=True)
def today(monkeypatch):
    monkeypatch.setattr(server, "ist_today_str", lambda: "2026-06-10")


def closed_may(api, **bk):
    api.seed("bookings", [booking(**bk)])
    r = api.client.post("/api/admin/months/close", json={"month": "2026-05"})
    assert r.status_code == 200, r.text
    return r.json()


def test_close_records_the_figures_and_only_ended_months_can_close(api):
    doc = closed_may(api, status="checked_out", actual_checkout_date="2026-05-12", charged_nights=2, charge_reason="normal")
    assert (doc["revenue"], doc["room_days"], doc["bookings"]) == (1000, 2, 1)
    assert api.client.post("/api/admin/months/close", json={"month": "2026-05"}).status_code == 400   # already
    assert api.client.post("/api/admin/months/close", json={"month": "2026-06"}).status_code == 400   # not ended
    m = api.client.get("/api/admin/months").json()["months"][0]
    assert m["month"] == "2026-05" and m["explained"] is True and m["current_revenue"] == 1000


def test_a_change_to_a_closed_month_is_refused_for_staff_and_recorded_for_an_admin_with_a_reason(api):
    closed_may(api, status="checked_out", actual_checkout_date="2026-05-12", charged_nights=2, charge_reason="normal",
               final_payment=600.0)
    body = {"cat_i_room_rent": 400, "cat_i_license_fee": 0, "reason": "bulk"}
    r = api.client.post("/api/bookings/b1/special-rate", json=body)            # admin, no reason header
    assert r.status_code == 409 and r.json()["detail"]["code"] == "closed_month_locked"
    assert api.find_one("bookings", {"id": "b1"})["total_amount"] == 1000
    r = api.client.post("/api/bookings/b1/special-rate", json=body, headers={HDR: "late discount agreed"})
    assert r.status_code == 200 and r.json()["total_amount"] == 800
    adj = api.find("month_adjustments")
    assert [(a["month"], a["difference"], a["reason"]) for a in adj] == [("2026-05", -200, "late discount agreed")]
    m = api.client.get("/api/admin/months").json()["months"][0]
    assert m["current_revenue"] == 800 and m["explained"] is True                # closed 1000 + adjustment -200
    api.as_role("staff")
    r = api.client.delete("/api/bookings/b1", headers={HDR: "x"})
    assert r.status_code == 403                                                 # delete is admin-only anyway


def test_staff_cannot_cancel_or_check_out_into_a_closed_month(api):
    closed_may(api, check_in_date="2026-05-30", check_out_date="2026-06-02")    # confirmed, crosses into June
    api.as_role("staff")
    r = api.client.post("/api/bookings/cancel", json={"booking_id": "b1", "reason": "x"})
    assert r.status_code == 409 and "Only an administrator" in r.json()["detail"]["message"]
    assert api.find_one("bookings", {"id": "b1"})["status"] == "confirmed"


def test_changes_that_do_not_touch_a_closed_month_are_not_affected(api):
    closed_may(api, status="checked_out", actual_checkout_date="2026-05-12", charged_nights=2, charge_reason="normal")
    api.seed("bookings", [booking(id="b2", booking_number="BK0002", room_ids=["r2"], room_numbers=["C1-02"],
                                  check_in_date="2026-06-10", check_out_date="2026-06-12")])
    checkin(api, "b2")
    assert api.find("month_adjustments") == []


def test_reopen_needs_a_reason_and_is_logged(api):
    closed_may(api)
    assert api.client.post("/api/admin/months/reopen", json={"month": "2026-05"}).status_code == 400
    assert api.client.post("/api/admin/months/reopen", json={"month": "2026-05", "reason": "accountant query"}).status_code == 200
    assert api.find("month_closes") == []
    assert [e["event"] for e in api.find("month_close_log")] == ["closed", "reopened"]


def test_month_close_is_admin_only(api):
    api.as_role("staff")
    assert api.client.post("/api/admin/months/close", json={"month": "2026-05"}).status_code == 403
    assert api.client.get("/api/admin/months").status_code == 403


def test_an_approved_correction_to_a_closed_month_is_recorded_as_an_adjustment(api, tmp_path, monkeypatch):
    from services import backup_service, corrections_service
    monkeypatch.setattr(backup_service, "BACKUP_DIR", tmp_path)
    for name in ("APPROVED_BILL_CORRECTIONS", "APPROVED_REFUND_DUE_RESETS", "APPROVED_CASH_LOG_SYNC"):
        monkeypatch.setattr(corrections_service, name, {})
    monkeypatch.setattr(corrections_service, "APPROVED_RECONCILIATIONS",
                        {"BK0001": {"label": "test", "extra_bed": (1, 2), "total": 1150.0}})
    closed_may(api, status="checked_out", actual_checkout_date="2026-05-12", charged_nights=2, charge_reason="normal",
               final_payment=600.0)
    assert api.client.post("/api/admin/corrections/apply").json()["applied"] == 1
    adj = api.find("month_adjustments")
    assert [(a["month"], a["difference"], a["action"]) for a in adj] == [("2026-05", 150, "data correction")]
    assert api.client.get("/api/admin/months").json()["months"][0]["explained"] is True
