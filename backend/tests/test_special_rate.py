"""
A special (negotiated) per-night rate set on a booking by an administrator — e.g. a bulk
booking — is what every bill and report charges (owner, Nov 2026).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from inprocess import api, server  # noqa: F401
from test_audit_endpoints import booking, checkin, checkout, reported_total

BULK = {"cat_i_room_rent": 470, "cat_i_license_fee": 30, "cat_ii_room_rent": 385, "cat_ii_license_fee": 15,
        "reason": "bulk booking"}


def test_special_rate_reprices_the_booking_and_flows_to_check_in_check_out_and_reports(api):
    api.seed("bookings", [booking(room_ids=["r1", "r3"], room_numbers=["C1-01", "C2-07"], room_categories=["Cat I", "Cat II"],
                                  num_rooms=2, total_amount=1800.0)])          # normal: 500 + 400 a night
    r = api.client.post("/api/bookings/b1/special-rate", json={**BULK, "cat_i_room_rent": 400, "cat_ii_room_rent": 300})
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["total_amount"] == 2 * (430 + 315) and b["balance_amount"] == 1490 - 400
    assert b["special_rate_reason"] == "bulk booking" and b["amendment_log"][-1]["source"] == "special_rate"
    assert checkin(api)["total_amount"] == 1490
    assert checkout(api, actual_checkout_date="2026-05-12", final_payment=1090)["total_amount"] == 1490
    assert reported_total(api, "b1")["total_amount"] == 1490


def test_special_rate_on_a_checked_out_booking_reprices_the_closed_bill(api):
    api.seed("bookings", [booking(status="checked_out", actual_checkout_date="2026-05-12", charged_nights=2,
                                  charge_reason="normal", extra_bed_charge_checkout=150.0, total_amount=1150.0,
                                  final_payment=750.0)])
    b = api.client.post("/api/bookings/b1/special-rate", json={"cat_i_room_rent": 470, "cat_i_license_fee": 30,
                                                                "reason": "bulk"}).json()
    assert b["total_amount"] == 1150 and b["balance_amount"] == 0
    b = api.client.post("/api/bookings/b1/special-rate", json={"cat_i_room_rent": 400, "cat_i_license_fee": 0,
                                                                "reason": "bulk"}).json()
    assert b["total_amount"] == 950 and b["balance_amount"] == -200


def test_rules(api):
    api.seed("bookings", [booking()])
    assert api.client.post("/api/bookings/b1/special-rate", json={"cat_i_room_rent": 400}).status_code == 400   # no licence
    assert api.client.post("/api/bookings/b1/special-rate", json={"cat_i_room_rent": 400, "cat_i_license_fee": 0}).status_code == 400  # no reason
    b = api.client.post("/api/bookings/b1/special-rate", json={}).json()                                        # remove
    assert b["special_rates"] is None and b["total_amount"] == 1000
    api.as_role("staff")
    assert api.client.post("/api/bookings/b1/special-rate", json=BULK).status_code == 403
