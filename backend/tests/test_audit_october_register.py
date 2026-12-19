"""
The October-2026 register reconciliation corrections (owner rulings, 18 Nov 2026): cancel a booking
that is not in the register, bill at the Org rate, waive an early-departure penalty, add extra beds
the register had, and move advance amounts. Previewed, guarded by the money engine, backed up,
logged and undoable. (Booking numbers/amounts are swapped for ones that fit the test rates:
Cat I Org 500/night, Non-Org 600/night, extra bed 75/day.)
"""
import asyncio
import copy
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from inprocess import api, server  # noqa: F401
from services import backup_service, corrections_service
from test_audit_endpoints import booking, reported_total

SPECS = {
    "BKN": {"org_rate": True, "total": 1000.0},                                  # Non-Org guest, register used Org
    "BKM": {"org_rate": True, "total": 1000.0},                                  # Org guest, one room overridden to Non-Org
    "BKZ": {"waive_penalty": True, "total": 500.0},                              # uninformed early departure
    "BKE": {"extra_bed": (1, 2), "total": 1150.0},                               # bed the register had
    "BKA": {"advance": (0.0, 500.0)},                                            # advance recorded differently
    "BKP": {"set_payments": ((400.0, 600.0), (400.0, 800.0))},                   # register shows it paid in full
    "BKX": {"cancel_total": 1000.0},                                             # not in the register
    "BKT": {"extra_bed_top_up": True, "total": 1300.0},                          # had a 1-day bed, register has 3 days
}


@pytest.fixture(autouse=True)
def approved(tmp_path, monkeypatch):
    monkeypatch.setattr(backup_service, "BACKUP_DIR", tmp_path)
    monkeypatch.setattr(corrections_service, "APPROVED_BILL_CORRECTIONS", {})
    monkeypatch.setattr(corrections_service, "APPROVED_REFUND_DUE_RESETS", {})
    monkeypatch.setattr(corrections_service, "APPROVED_CASH_LOG_SYNC", {})
    monkeypatch.setattr(corrections_service, "APPROVED_RECONCILIATIONS", SPECS)


def out(**kw):
    base = dict(status="checked_out", actual_checkout_date="2026-05-12", charged_nights=2, charge_reason="normal",
                room_rent_total=940.0, license_fee_total=60.0, advance_paid=400.0)
    base.update(kw)
    return booking(**base)


def seed(api):
    api.seed("bookings", [
        out(id="n", booking_number="BKN", is_org=False, total_amount=1200.0, room_rent_total=1140.0,
            final_payment=800.0, balance_amount=0.0),
        out(id="m", booking_number="BKM", room_guest_mapping=[{"room_number": "C1-01", "charge_category": "Non-Org", "guest": "x"}],
            total_amount=1200.0, room_rent_total=1140.0, final_payment=800.0, balance_amount=0.0),
        out(id="z", booking_number="BKZ", check_out_date="2026-05-14", actual_checkout_date="2026-05-11", charged_nights=4,
            charge_reason="early_checkout_not_informed", total_amount=2000.0, room_rent_total=1880.0, license_fee_total=120.0,
            final_payment=1600.0, balance_amount=0.0),
        out(id="e", booking_number="BKE", total_amount=1000.0, final_payment=600.0, balance_amount=0.0),
        out(id="a", booking_number="BKA", advance_paid=0.0, total_amount=1000.0, final_payment=1000.0, balance_amount=0.0),
        out(id="t", booking_number="BKT", total_amount=1150.0, extra_beds_checkout=1, extra_bed_days=2,
            extra_bed_charge_checkout=150.0, final_payment=750.0, balance_amount=0.0),
        out(id="p", booking_number="BKP", total_amount=1200.0, advance_paid=400.0, final_payment=600.0, balance_amount=200.0),
        out(id="x", booking_number="BKX", total_amount=1000.0, final_payment=600.0, balance_amount=0.0),
    ])


def docs(api):
    return {b["id"]: b for b in api.find("bookings")}


def test_preview_describes_each_change_and_changes_nothing(api):
    seed(api)
    before = api.find("bookings")
    plan = {p["booking_number"]: p for p in api.client.get("/api/admin/corrections").json()["preview"]}
    assert all(plan[n]["status"] == "ready" for n in SPECS), {n: plan[n]["reason"] for n in SPECS}
    assert plan["BKN"]["after"]["total_amount"] == 1000.0 and plan["BKN"]["after"]["balance_amount"] == -200.0
    assert "over-collected by 200" in plan["BKN"]["note"]
    assert plan["BKZ"]["after"]["charge_reason"] == "early_checkout_penalty_waived" and plan["BKZ"]["after"]["charged_nights"] == 1
    assert plan["BKE"]["after"]["extra_bed_charge_checkout"] == 150.0 and plan["BKE"]["after"]["total_amount"] == 1150.0
    assert plan["BKA"]["after"] == {"advance_paid": 500.0, "final_payment": 500.0}
    assert plan["BKX"]["after"]["status"] == "cancelled" and "NOT refunded" in plan["BKX"]["note"]
    assert api.find("bookings") == before and api.find("data_corrections") == []


def test_apply_makes_the_reports_match_the_register_amounts(api):
    seed(api)
    res = api.client.post("/api/admin/corrections/apply").json()
    assert res["applied"] == 8 and res["backup_id_before"]
    now = docs(api)
    assert {i: reported_total(api, i)["total_amount"] for i in "nmze"} == {"n": 1000, "m": 1000, "z": 500, "e": 1150}
    assert now["z"]["charged_nights"] == 1 and now["z"]["charge_reason"] == "early_checkout_penalty_waived"
    assert (now["e"]["extra_beds_checkout"], now["e"]["extra_bed_days"], now["e"]["extra_bed_charge_checkout"]) == (1, 2, 150.0)
    assert (now["a"]["advance_paid"], now["a"]["final_payment"], now["a"]["total_amount"]) == (500.0, 500.0, 1000.0)
    assert now["a"]["advance_paid"] + now["a"]["final_payment"] == 1000.0, "the cash is unchanged"
    assert now["x"]["status"] == "cancelled"
    assert (now["p"]["advance_paid"], now["p"]["final_payment"], now["p"]["balance_amount"]) == (400.0, 800.0, 0.0)
    assert (now["t"]["extra_beds_checkout"], now["t"]["extra_bed_days"], now["t"]["extra_bed_charge_checkout"], now["t"]["total_amount"]) == (1, 4, 300.0, 1300.0)
    assert now["m"]["room_guest_mapping"][0]["charge_category"] == "Org" and now["m"]["room_guest_mapping"][0]["guest"] == "x"
    assert now["n"]["room_guest_mapping"] == [{"room_number": "C1-01", "room_category": "Cat I", "charge_category": "Org"}]
    assert all(d["amendment_log"][-1]["source"] == "data_correction" for d in now.values())


def test_a_cancelled_booking_leaves_every_report(api):
    seed(api)
    api.client.post("/api/admin/corrections/apply")
    q = {"status": {"$in": ["confirmed", "checked_in", "checked_out"]}}
    assert {b["booking_number"] for b in api.find("bookings", q)} == set(SPECS) - {"BKX"}


def test_undo_puts_every_original_back(api):
    seed(api)
    original = copy.deepcopy(docs(api))
    batch = api.client.post("/api/admin/corrections/apply").json()["batch_id"]
    assert api.client.post(f"/api/admin/corrections/undo/{batch}").json()["restored"] == 8
    now = docs(api)
    for i, o in original.items():
        n = dict(now[i])
        n.pop("updated_at", None); n.pop("amendment_log", None)
        o = {k: v for k, v in o.items() if k != "updated_at"}
        # fields the correction added (absent before) are back to "absent or null"
        for k in set(n) - set(o):
            assert n[k] in (None, [], 0, 0.0), (i, k, n[k])
            n.pop(k)
        assert n == o, i


def test_a_booking_is_skipped_when_the_engine_would_not_match_the_register(api):
    seed(api)
    corrections_service.APPROVED_RECONCILIATIONS["BKN"] = {"org_rate": True, "total": 900.0}
    plan = {p["booking_number"]: p for p in api.client.get("/api/admin/corrections").json()["preview"]}
    assert plan["BKN"]["status"] == "skipped" and "not the register's 900" in plan["BKN"]["reason"]
    assert plan["BKM"]["status"] == "ready"


def test_guards_refuse_changed_records(api):
    seed(api)
    asyncio.run(api.db.bookings.update_one({"id": "a"}, {"$set": {"advance_paid": 100.0}}))      # not the audited 0
    asyncio.run(api.db.bookings.update_one({"id": "z"}, {"$set": {"charge_reason": "normal"}}))   # no longer a penalty
    asyncio.run(api.db.bookings.update_one({"id": "e"}, {"$set": {"extra_bed_charge_checkout": 75.0}}))
    asyncio.run(api.db.bookings.update_one({"id": "x"}, {"$set": {"total_amount": 5.0}}))
    plan = {p["booking_number"]: p for p in api.client.get("/api/admin/corrections").json()["preview"]}
    for n in ("BKA", "BKZ", "BKE", "BKX"):
        assert plan[n]["status"] == "skipped", n
    assert "not the 0 the audit saw" in plan["BKA"]["reason"]


def test_applying_twice_changes_nothing_the_second_time(api):
    seed(api)
    api.client.post("/api/admin/corrections/apply")
    again = api.client.post("/api/admin/corrections/apply").json()
    assert again["applied"] == 0


def test_the_real_approved_list_covers_exactly_the_agreed_bookings():
    # (the fixture patched it; reload the module's own literal for this check)
    import importlib
    mod = importlib.reload(corrections_service)
    later = {**mod.SEPTEMBER_RECONCILIATIONS, **mod.NOVEMBER_RECONCILIATIONS}
    real = {k: v for k, v in mod.APPROVED_RECONCILIATIONS.items() if k not in later}   # October only
    assert sum(1 for v in real.values() if v.get("extra_bed")) == 2 and sum(1 for v in real.values() if v.get("extra_bed_top_up")) == 5
    assert sum(1 for v in real.values() if v.get("org_rate")) == 8
    assert {n for n, v in real.items() if v.get("waive_penalty")} == {"BK1138", "BK1184"}
    assert {n for n, v in real.items() if v.get("set_payments")} == {"BK1159", "BK1279", "BK1286"}
    assert "BK1226" not in real and "BK1031" not in real


def test_the_september_list_matches_the_accountants_sheet():
    import importlib
    sep = importlib.reload(corrections_service).SEPTEMBER_RECONCILIATIONS
    assert sum(1 for v in sep.values() if v.get("special_rates")) == 2           # bulk booking (other 7 applied 30 Nov)
    assert sum(1 for v in sep.values() if v.get("remove_extra_bed")) == 7       # group beds were never charged
    assert sum(1 for v in sep.values() if v.get("org_rate")) == 21               # 20 Non-Org bookings + BK0791
    assert {n for n, v in sep.items() if v.get("waive_penalty")} == {"BK0791", "BK0802"}
    assert sum(1 for v in sep.values() if v.get("extra_bed")) == 8
    assert sep["BK1049"]["total"] == 12000 and sep["BK0788"]["total"] == 4200   # as the accountant's sheet
    assert sep["BK1170"]["set_payments"] == ((400.0, 100.0), (600.0, 100.0))
    assert all(v["label"] == "September register" for v in sep.values())


def test_a_special_rate_correction_reprices_to_the_bulk_rate(api):
    corrections_service.APPROVED_RECONCILIATIONS["BKG"] = {"label": "September register", "total": 800.0,
        "special_rates": {"Cat I": {"room_rent": 390.0, "license_fee": 10.0}}}
    api.seed("bookings", [out(id="g", booking_number="BKG", total_amount=1400.0, room_rent_total=1340.0,
                              license_fee_total=60.0, final_payment=600.0, balance_amount=400.0)])
    plan = {p["booking_number"]: p for p in api.client.get("/api/admin/corrections").json()["preview"]}
    assert plan["BKG"]["status"] == "ready" and plan["BKG"]["label"] == "September register", plan["BKG"]["reason"]
    api.client.post("/api/admin/corrections/apply")
    assert reported_total(api, "g")["total_amount"] == 800
    assert api.find_one("bookings", {"id": "g"})["balance_amount"] == -200     # paid 1,000 against 800: shown, not hidden


def test_remove_an_extra_bed_that_was_never_charged(api):
    corrections_service.APPROVED_RECONCILIATIONS["BKR"] = {"label": "September register", "remove_extra_bed": True, "total": 1000.0}
    api.seed("bookings", [out(id="r", booking_number="BKR", extra_beds_checkout=1, extra_bed_days=2, extra_bed_charge_checkout=150.0,
                              total_amount=1150.0, final_payment=600.0, balance_amount=150.0)])
    api.client.post("/api/admin/corrections/apply")
    b = api.find_one("bookings", {"id": "r"})
    assert (b["extra_bed_charge_checkout"], b["total_amount"], b["balance_amount"]) == (0.0, 1000.0, 0.0)
    assert reported_total(api, "r")["total_amount"] == 1000


def test_bill_named_rooms_at_given_categories(api):
    corrections_service.APPROVED_RECONCILIATIONS["BKC2"] = {"label": "September register", "total": 2000.0,
        "charge_categories": {"C1-01": "Non-Org", "C2-07": "Cat II"}}
    api.seed("bookings", [out(id="c2", booking_number="BKC2", room_ids=["r1", "r3"], room_numbers=["C1-01", "C2-07"],
                              room_categories=["Cat I", "Cat II"], num_rooms=2, total_amount=1700.0,
                              room_guest_mapping=[{"room_number": "C1-01", "charge_category": "Cat I"},
                                                  {"room_number": "C2-07", "charge_category": "Non-Org"}])])
    plan = {p["booking_number"]: p for p in api.client.get("/api/admin/corrections").json()["preview"]}
    assert plan["BKC2"]["status"] == "ready", plan["BKC2"]["reason"]
    api.client.post("/api/admin/corrections/apply")
    assert reported_total(api, "c2")["total_amount"] == 2000      # test rates: 2 x 600 Non-Org + 2 x 400 Org Cat II


def test_the_november_list_matches_the_register():
    import importlib
    nov = importlib.reload(corrections_service).NOVEMBER_RECONCILIATIONS
    assert set(nov) == {"BK1189", "BK1350", "BK1443", "BK1551", "BK1330", "BK1493", "BK1293", "BK1436"}
    assert nov["BK1293"]["reinstate"]["check_in"] == "2026-11-14" and nov["BK1293"]["total"] == 2400


def test_a_booking_cancelled_by_mistake_is_reinstated_with_its_real_dates(api):
    corrections_service.APPROVED_RECONCILIATIONS["BKR"] = {"label": "November register", "total": 1000.0, "reinstate": {
        "was_check_in": "2026-04-10", "check_in": "2026-05-10", "check_out": "2026-05-12", "room": "C1-01", "final_payment": 600.0}}
    api.seed("bookings", [booking(id="r", booking_number="BKR", status="cancelled", check_in_date="2026-04-10",
                                  check_out_date="2026-04-12", total_amount=1000.0, advance_paid=400.0, final_payment=0.0)])
    plan = {p["booking_number"]: p for p in api.client.get("/api/admin/corrections").json()["preview"]}
    assert plan["BKR"]["status"] == "ready", plan["BKR"]["reason"]
    assert "No refund was ever recorded" in plan["BKR"]["note"]
    api.client.post("/api/admin/corrections/apply")
    b = api.find_one("bookings", {"id": "r"})
    assert (b["status"], b["check_in_date"], b["actual_checkout_date"], b["balance_amount"]) == ("checked_out", "2026-05-10", "2026-05-12", 0.0)
    assert reported_total(api, "r")["total_amount"] == 1000


def test_reinstating_is_refused_if_the_room_was_taken_or_a_refund_is_pending(api):
    corrections_service.APPROVED_RECONCILIATIONS["BKR"] = {"label": "x", "total": 1000.0, "reinstate": {
        "was_check_in": "2026-04-10", "check_in": "2026-05-10", "check_out": "2026-05-12", "room": "C1-01", "final_payment": 600.0}}
    api.seed("bookings", [booking(id="r", booking_number="BKR", status="cancelled", check_in_date="2026-04-10", check_out_date="2026-04-12"),
                          out(id="o", booking_number="BKO", check_in_date="2026-05-11", check_out_date="2026-05-13", actual_checkout_date="2026-05-13")])
    plan = {p["booking_number"]: p for p in api.client.get("/api/admin/corrections").json()["preview"]}
    assert plan["BKR"]["status"] == "skipped" and "held by BKO" in plan["BKR"]["reason"]


def test_set_the_extra_beds_of_a_multi_room_booking(api):
    corrections_service.APPROVED_RECONCILIATIONS["BKS"] = {"label": "November register", "set_extra_bed": (2, 1), "total": 650.0}
    api.seed("bookings", [out(id="s", booking_number="BKS", check_out_date="2026-05-11", actual_checkout_date="2026-05-11",
                              charged_nights=1, extra_beds_checkout=1, extra_bed_days=1, extra_bed_charge_checkout=75.0,
                              total_amount=575.0, advance_paid=0.0, final_payment=650.0, balance_amount=-75.0)])
    plan = {p["booking_number"]: p for p in api.client.get("/api/admin/corrections").json()["preview"]}
    assert plan["BKS"]["status"] == "ready", plan["BKS"]["reason"]
    api.client.post("/api/admin/corrections/apply")
    b = api.find_one("bookings", {"id": "s"})
    assert (b["extra_beds_checkout"], b["extra_bed_days"], b["extra_bed_charge_checkout"], b["total_amount"], b["balance_amount"]) == (2, 1, 150.0, 650.0, 0.0)
    assert reported_total(api, "s")["total_amount"] == 650
