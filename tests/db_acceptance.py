"""Authority, customer isolation and migration regression tests against PostgreSQL."""

from testdb import ADMIN, OTHER, call, database, sample, transaction
from copy import deepcopy
import json


def run(db):
    book = sample()
    c = book["cycles"][0]
    a, b = c["customers"][:2]
    b["name"] = a["name"]
    a["phone"] = "SECRET PHONE"
    other = deepcopy(c)
    other["id"] = "cycle-b"
    other["orders"][0]["lines"][0]["name"] = "wrong-cycle"
    book["cycles"].append(other)
    c["orders"][1]["lines"][0]["name"] = "wrong-recipient"
    c["orders"][0]["payments"] = [dict(amount=2500, date=c["end"], method="轉帳", note="SECRET")]
    c["orders"][0]["future"] = "SECRET FIELD"
    c["orders"][0]["lines"][0]["internal"] = "SECRET"
    c["orders"][4]["canceled"] = True
    c["orders"][4]["payments"] = []

    def save(rev, data=book, restore=False, fail=None):
        return call(db, "rb_save", dict(p_data=data, p_rev=rev, p_restore=restore), fail=fail)

    def issue(u, proof, rev=1, fail=None):
        return call(
            db,
            "rb_issue",
            dict(p_cycle=c["id"], p_customer=u["id"], p_proof=proof, p_days=7, p_rev=rev),
            fail=fail,
        )

    def view(key):
        return call(db, "rb_statement", {"p_proof": key}, who=None)

    for scope in ("anon", "authenticated"):
        for tbl in (
            "public.robbit_backups",
            "robbit_private.books",
            "robbit_private.shares",
            "robbit_private.administrator",
        ):
            db(f"set role {scope}; select * from {tbl};", "permission denied")
            db(f"set role {scope}; delete from {tbl};", "permission denied")
    call(db, "rb_open", who=None, fail="permission denied")
    call(db, "rb_open", who=OTHER, fail="ADMIN_REQUIRED")
    call(db, "rb_save", dict(p_data=book, p_rev=0, p_restore=False), who=OTHER, fail="ADMIN_REQUIRED")
    call(db, "rb_save", dict(p_data=book, p_rev=0, p_restore=False), who=None, fail="permission denied")
    call(db, "rb_snapshots", who=OTHER, fail="ADMIN_REQUIRED")
    assert call(db, "rb_open")["meta"]["revision"] == 0
    assert [x["label"] for x in call(db, "rb_snapshots")] == ["既有快照"]
    assert not call(
        db, "rb_snapshot", {"p_id": db(f"select id from public.robbit_backups where user_id='{OTHER}'")}
    )
    assert save(0)["revision"] == 1
    save(0, fail="REVISION_CONFLICT")
    invalid = deepcopy(book)
    invalid["cycles"][0]["customers"].append(a)
    save(1, invalid, fail="INVALID_SCOPE")
    issue({"id": "unknown"}, "b" * 64, fail="INVALID_SCOPE")
    x, y, z = "a" * 64, "b" * 64, "c" * 64
    grant = issue(a, x)[0]
    issue(b, y)
    assert not view("0" * 64) and not view(None)
    one, two = view(x), view(y)
    assert set(one) == {"name", "start", "end", "orders", "checkedAt", "expiresAt"}
    assert len(one["orders"]) == 1 and len(two["orders"]) == 2
    assert "wrong-recipient" in str(two)
    assert all(
        t not in str(one)
        for t in ("SECRET", "wrong-", "private", "cost", "Cost", "note", "tier", "phone", "customerId")
    )
    order = one["orders"][0]
    assert set(order) == {"number", "date", "fulfillment", "discount", "shipping", "lines", "payments"}
    assert set(order["lines"][0]) == {"name", "unit", "qty", "price"}
    assert set(order["payments"][0]) == {"date", "amount", "method"}
    c["orders"][0]["payments"][0]["amount"] = 3500
    assert len(save(1)["links"]) == 2
    assert view(x)["orders"][0]["payments"][0]["amount"] == 3500
    issue(a, z, 2)
    assert not view(x) and view(z)
    call(db, "rb_revoke", {"p_id": grant["id"]}, fail="LINK_CHANGED")
    grant = next(r for r in call(db, "rb_open")["links"] if r["customerId"] == a["id"])
    call(db, "rb_revoke", {"p_id": grant["id"]})
    assert not view(z) and view(y)
    db("update robbit_private.shares set expires_at=now()-interval '1 day';")
    assert not view(y)
    issue(a, x, 2)
    a["phone"] = "new recipient"
    assert not save(2)["links"] and not view(x)
    issue(a, x, 3)
    sid = call(db, "rb_backup", {"p_rev": 3, "p_label": "測試備份"})
    assert call(db, "rb_snapshot", {"p_id": sid}) == book
    assert not save(3, book, True)["links"] and not view(x)
    assert call(db, "rb_snapshots")[0]["label"] == "還原前自動快照"
    db(
        transaction(ADMIN).replace(
            "DO $$ BEGIN IF EXISTS(SELECT 1 FROM robbit_meta.applied",
            "UPDATE robbit_meta.applied SET digest='corrupt'; DO $$ BEGIN IF EXISTS(SELECT 1 FROM robbit_meta.applied",
        ),
        "Changed or out-of-order",
    )
    assert "Already applied" in db(transaction(ADMIN))
    print(
        "PASS PostgreSQL: migrations, ACL, owner, revision, snapshot, same-name/period isolation, fields, payment, reissue, revoke, expiry, restore."
    )


if __name__ == "__main__":
    with database() as db:
        run(db)
