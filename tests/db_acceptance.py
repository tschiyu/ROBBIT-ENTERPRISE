"""Authority, customer isolation and migration regression tests against PostgreSQL."""

from testdb import ADMIN, OTHER, call, database, sample, transaction, assert_migration_log
from copy import deepcopy
import json


def run(db):
    book = sample()
    c = book["cycles"][0]
    c["products"][0]["photoFrame"]={"mode":"cover","zoom":175,"x":30,"y":70}
    a, b = c["customers"][:2]
    b["name"] = a["name"]
    a["phone"] = "SECRET PHONE"
    other = deepcopy(c)
    other["id"] = "cycle-b"
    other["orders"][0]["lines"][0]["name"] = "wrong-cycle"
    book["cycles"].append(other)
    c["orders"][1]["lines"][0]["name"] = "wrong-recipient"
    c["orders"][0]["payments"] = [dict(amount=2500, date=c["end"], method="轉帳", note="SECRET")]
    o=c["orders"][0]
    o["lines"]=[dict(o["lines"][0],qty=30)]
    pid=o["lines"][0]["productId"]
    o["fulfillment"]="部分交付"
    o["deliveries"]=[dict(id="SECRET BATCH "+str(i),date=o["date"],note="SECRET DELIVERY NOTE",
        items=[dict(productId=pid,qty=n)]) for i,n in enumerate([4,16])]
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
    call(
        db, "rb_save", dict(p_data=book, p_rev=0, p_restore=False), who=OTHER, fail="ADMIN_REQUIRED"
    )
    call(
        db,
        "rb_save",
        dict(p_data=book, p_rev=0, p_restore=False),
        who=None,
        fail="permission denied",
    )
    call(db, "rb_snapshots", who=OTHER, fail="ADMIN_REQUIRED")
    assert call(db, "rb_open")["meta"]["revision"] == 0
    assert [x["label"] for x in call(db, "rb_snapshots")] == ["既有快照"]
    assert not call(
        db,
        "rb_snapshot",
        {"p_id": db(f"select id from public.robbit_backups where user_id='{OTHER}'")},
    )
    assert save(0)["revision"] == 1
    assert call(db,"rb_open")["state"]==book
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
        for t in (
            "SECRET",
            "wrong-",
            "private",
            "cost",
            "Cost",
            "note",
            "tier",
            "phone",
            "customerId",
            "photoFrame",
            "'image'",
        )
    )
    order = one["orders"][0]
    assert set(order) == {
        "number",
        "date",
        "fulfillment",
        "discount",
        "shipping",
        "lines",
        "payments",
        "deliveryProgress",
        "deliveries",
    }
    assert set(order["lines"][0]) == {"name", "unit", "qty", "price"}
    assert set(order["payments"][0]) == {"date", "amount", "method"}
    assert order["deliveryProgress"]==[dict(name=o["lines"][0]["name"],unit=o["lines"][0]["unit"],ordered=30,delivered=20)]
    assert [b["items"][0]["qty"] for b in order["deliveries"]]==[4,16]
    assert all(set(b)=={"date","items"} and set(b["items"][0])=={"name","unit","qty"} for b in order["deliveries"])
    assert not any(b["deliveries"] for b in two["orders"])
    o["deliveries"].append(dict(id="SECRET BATCH 3",date=o["date"],note="SECRET",items=[dict(productId=pid,qty=10)]))
    o["fulfillment"]="已交付"
    c["orders"][0]["payments"][0]["amount"] = 3500
    assert len(save(1)["links"]) == 2
    assert view(x)["orders"][0]["payments"][0]["amount"] == 3500
    assert view(x)["orders"][0]["deliveryProgress"][0]["delivered"]==30
    assert view(x)["orders"][0]["fulfillment"]=="已交付"
    for role in ("anon","authenticated"):
        db(f"set role {role};select robbit_private.delivery_view('{{}}'::jsonb);","permission denied")
    print("PASS V2.8.0 customer delivery projection and private note/ID isolation.")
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


def team_checks(db):
    member = "00000000-0000-4000-8000-000000000003"
    second = "00000000-0000-4000-8000-000000000004"
    third = "00000000-0000-4000-8000-000000000005"

    def status(uid):
        return call(db, "rb_access", who=uid)

    def record(email):
        return next(x for x in call(db, "rb_team")["members"] if x["email"] == email)

    def decide(row, action, who=ADMIN, fail=None):
        return call(db, "rb_review", dict(p_request=row["request"], p_action=action), who, fail)

    for role in ("anon", "authenticated"):
        db(f"set role {role};select * from robbit_private.members;", "permission denied")
        db(
            f"set role {role};update robbit_private.members set state='approved';",
            "permission denied",
        )
    assert status(ADMIN) == {"role": "owner"}
    assert status(OTHER) == {"role": "none"}
    for fn in ("rb_access", "rb_team"):
        call(db, fn, who=None, fail="permission denied")
    call(db, "rb_team", who=OTHER, fail="ADMIN_REQUIRED")
    data = sample()
    call(db, "rb_open")
    call(db, "rb_save", dict(p_data=data, p_rev=0, p_restore=False))
    for uid, mail in [(member, "lin"), (second, "wei"), (third, "chen")]:
        db(
            f"""insert into auth.users(id,email,confirmation_sent_at,raw_user_meta_data)
          values('{uid}','{mail}@example.test',now(),
          '{{"robbit_application":"team-v1","robbit_name":"林小姐","role":"owner","state":"approved"}}');"""
        )
    assert status(member) == {"role": "unconfirmed"}
    assert call(db, "rb_team")["members"] == []
    db(
        f"update auth.users set email_confirmed_at=now() where id in ('{member}','{second}','{third}');"
    )
    assert status(member) == {"role": "pending"}
    assert status(member) == {"role": "pending"}
    row = record("lin@example.test")
    assert row["state"] == "pending" and len(call(db, "rb_team")["members"]) == 3
    decide(row, "approve", None, "permission denied")
    decide(row, "approve", member, "ADMIN_REQUIRED")
    call(db, "rb_team", who=member, fail="ADMIN_REQUIRED")
    call(db, "rb_open", who=member, fail="ADMIN_REQUIRED")
    call(db, "rb_snapshots", who=member, fail="ADMIN_REQUIRED")
    decide(row, "restore", fail="REVIEW_CHANGED")
    assert decide(row, "approve")["state"] == "approved"
    decide(row, "approve", fail="REVIEW_CHANGED")
    assert status(member) == {"role": "manager"}
    # Heartbeats derive identity server-side, aggregate distinct accounts and
    # never mutate the book revision. Expiration is based on database time.
    a,b,c=("00000000-0000-4000-8000-000000001001","00000000-0000-4000-8000-000000001002","00000000-0000-4000-8000-000000001003")
    def ping(session, online=True, who=ADMIN, fail=None):
        return call(db,"rb_presence",dict(p_session=session,p_online=online),who,fail)
    def online(result): return {r["email"] for r in result["members"] if r["online"]}
    rev=call(db,"rb_open")["meta"]["revision"]
    ping(a,who=None,fail="permission denied")
    ping(a,who=OTHER,fail="ADMIN_REQUIRED")
    for role in ("anon","authenticated"):
        db(f"set role {role};select * from robbit_private.manager_presence;","permission denied")
    assert online(ping(a))=={"owner@example.test"}
    assert online(ping(b,who=member))=={"owner@example.test","lin@example.test"}
    assert online(ping(c,who=member))=={"owner@example.test","lin@example.test"}
    # Member cannot remove an owner's session, and one tab leaving does not
    # disconnect another tab of the same manager.
    assert online(ping(a,False,member))=={"owner@example.test","lin@example.test"}
    assert online(ping(b,False,member))=={"owner@example.test","lin@example.test"}
    db(f"update robbit_private.manager_presence set last_seen=now()-interval '91 seconds' where user_id='{member}';")
    assert online(ping(a))=={"owner@example.test"}
    assert call(db,"rb_open")["meta"]["revision"]==rev
    ping(c,who=member)
    print("PASS presence: authenticated manager only, distinct users, leave scope, server expiry, no revision change.")
    fresh = call(db, "rb_open", who=member)
    assert fresh["state"] == dict(schema=1,cycles=[],active=None) and fresh["meta"]["revision"] == 1
    def scope(action,who=ADMIN,cy=None,m=None,t=None,code=None,fail=None):
        return call(db,"rb_scope",dict(p_action=action,p_cycle=cy,p_member=m,p_ticket=t,p_code=code),who,fail)
    def save_as(actor,doc,rev,fail=None,restore=False):
        return call(db,"rb_save",dict(p_data=doc,p_rev=rev,p_restore=restore),actor,fail)
    for table in ["cycle_access","invites","cycle_requests"]:
        db(f"set role authenticated; select * from robbit_private.{table};","permission denied")
    scope("list",None,fail="permission denied")
    scope("list",second,fail="ADMIN_REQUIRED")
    assert call(db,"rb_team",who=member)["members"]==[]
    assert db("select count(*) from robbit_private.books")=="1"
    decide(record("lin@example.test"), "revoke", member, "OWNER_REQUIRED")
    decide(record("wei@example.test"), "reject", member,"OWNER_REQUIRED")
    decide(record("wei@example.test"), "reject")
    assert status(second) == {"role": "rejected"}
    call(db, "rb_open", who=second, fail="ADMIN_REQUIRED")
    decide(record("wei@example.test"), "restore", member, "OWNER_REQUIRED")
    decide(record("wei@example.test"), "restore")
    assert status(second) == {"role": "manager"}
    decide(record("wei@example.test"), "revoke", member, "OWNER_REQUIRED")
    decide(record("chen@example.test"), "approve", member,"OWNER_REQUIRED")
    decide(record("chen@example.test"), "approve")
    assert status(third) == {"role": "manager"}
    cy=data["cycles"][0]["id"]
    handle=record("lin@example.test")["request"]
    save_as(member,data,1,"SCOPE_DENIED")
    save_as(member,data,1,"OWNER_REQUIRED",True)
    snap=call(db,"rb_backup",dict(p_label="完整",p_rev=1))
    for fn,args in [("rb_snapshot",dict(p_id=snap)),("rb_snapshots",{}),("rb_backup",dict(p_label="x",p_rev=1))]:
        call(db,fn,args,member,"OWNER_REQUIRED")
    assert call(db,"rb_snapshot",dict(p_id=snap))==data
    own=sample()
    created=own["active"]
    assert save_as(member,own,1)["revision"]==2
    assert call(db,"rb_open",who=member)["state"]==own
    assert call(db,"rb_open",who=second)["state"]["cycles"]==[]
    assert call(db,"rb_open")["state"]["cycles"]==data["cycles"]+own["cycles"]
    assert scope("list",member)["grants"][0]["origin"]=="created"
    for action in ("invite","close","assign","remove","approve","reject"):
        scope(action,member,cy,handle,fail="OWNER_REQUIRED")
    issue=dict(p_cycle=cy,p_customer=data["cycles"][0]["customers"][0]["id"],p_proof="a"*64,p_days=7,p_rev=2)
    sid=call(db,"rb_issue",issue)[0]["id"]
    call(db,"rb_issue",issue,member,"SCOPE_DENIED")
    call(db,"rb_revoke",dict(p_id=sid),member,"LINK_CHANGED")
    assert call(db,"rb_open",who=member)["links"]==[]
    assert save_as(member,own,2)["links"]==[]
    assert call(db,"rb_open")["state"]["cycles"][0]==data["cycles"][0]
    scope("assign",cy=cy,m=handle)
    save_as(member,own,3,"REVISION_CONFLICT")
    assert len(call(db,"rb_open",who=member)["state"]["cycles"])==2
    save_as(member,own,4,"SCOPE_DENIED")
    scope("remove",cy=cy,m=handle)
    assert call(db,"rb_open",who=member)["state"]==own
    token=scope("invite",cy=cy)["code"]
    scope("apply",member,code=token)
    assert cy not in json.dumps(scope("list",member))
    t=scope("list")["pending"][0]["ticket"]
    scope("reject",t=t)
    scope("approve",t=t,fail="REVIEW_CHANGED")
    scope("apply",member,code=token)
    scope("close",cy=cy)
    assert not scope("list")["pending"]
    scope("apply",member,code=token,fail="BAD_INVITE")
    expired=scope("invite",cy=cy)["code"]
    db("update robbit_private.invites set expires=now()-interval '1 hour'")
    scope("apply",member,code=expired,fail="BAD_INVITE")
    token=scope("invite",cy=cy)["code"]
    assert scope("apply",member,code=token)["state"]=="pending"
    scope("apply",member,code=token)
    assert len(scope("list")["pending"])==1
    assert call(db,"rb_open",who=member)["state"]==own
    t=scope("list")["pending"][0]["ticket"]
    scope("approve",member,t=t,fail="OWNER_REQUIRED")
    scope("approve",t=t)
    scope("approve",t=t,fail="REVIEW_CHANGED")
    visible=call(db,"rb_open",who=member)
    assert len(visible["state"]["cycles"])==2
    visible["state"]["cycles"][0]["name"]="共同管理者更新"
    assert save_as(member,visible["state"],6)["revision"]==7
    assert call(db,"rb_open")["state"]["cycles"][0]["name"]=="共同管理者更新"
    call(db,"rb_issue",dict(issue,p_rev=7,p_proof="b"*64),member)
    scope("remove",cy=cy,m=handle)
    assert call(db,"rb_statement",dict(p_proof="b"*64),None) is None
    save_as(member,visible["state"],7,"REVISION_CONFLICT")
    save_as(member,visible["state"],8,"SCOPE_DENIED")
    assert call(db,"rb_open",who=member)["state"]==own
    scope("invite",cy=created)
    save_as(ADMIN,call(db,"rb_open")["state"],8,restore=True)
    assert not scope("list")["grants"] and not scope("list")["invites"]
    assert not call(db,"rb_open",who=member)["state"]["cycles"]
    print("PASS scoped creation, assignment, invitations, rejection, expiration, replay, isolation, revocation and restore.")
    db(f"update auth.users set email='changed@example.test' where id='{third}';")
    assert status(third) == {"role": "changed"}
    call(db, "rb_open", who=third, fail="ADMIN_REQUIRED")
    decide(record("chen@example.test"), "revoke")
    decide(record("chen@example.test"), "restore", fail="IDENTITY_CHANGED")
    decide(record("lin@example.test"), "revoke")
    assert status(member) == {"role": "revoked"}
    assert "lin@example.test" not in {r["email"] for r in ping(a)["members"]}
    ping(c,who=member,fail="ADMIN_REQUIRED")
    for fn, args in [
        ("rb_open", {}),
        ("rb_snapshots", {}),
        ("rb_team", {}),
        ("rb_save", dict(p_data=data, p_rev=2, p_restore=False)),
        ("rb_backup", dict(p_label="拒絕", p_rev=2)),
        ("rb_snapshot", dict(p_id=snap)),
        ("rb_revoke", dict(p_id=snap)),
        ("rb_issue", dict(p_cycle="x", p_customer="y", p_proof="c" * 64, p_days=7, p_rev=2)),
    ]:
        call(db, fn, args, who=member, fail="ADMIN_REQUIRED")
    db(
        f"""update auth.users set raw_user_meta_data='{{"robbit_application":"team-v1","role":"owner"}}' where id='{member}';"""
    )
    assert status(member) == {"role": "revoked"}
    decide(record("lin@example.test"), "restore")
    assert status(member) == {"role": "manager"}
    assert db("select owner_id from robbit_private.administrator") == ADMIN
    assert len(call(db, "rb_team")["members"]) == 3
    print(
        "PASS shared ledger, pending, forged role ignored, owner-only review, self-review denied, duplicate and stale review, reject, suspend, restore, changed identity, book and snapshot isolation."
    )


if __name__ == "__main__":
    with database() as db:
        run(db)
    with database() as db:
        team_checks(db)

    import tempfile, shutil
    from pathlib import Path
    from testdb import ROOT
    migrations=ROOT/"supabase/migrations"
    legacy_two=("20261217000100_ledger.sql", "20261217000200_team.sql")
    legacy_three=legacy_two+("20261218000100_presence.sql",)
    delivery="20261223000100_deliveries.sql"
    legacy_four=legacy_three+(delivery,)
    current=legacy_four+("20270101000100_cycle_access.sql",)
    # The fixture prefixes are intentionally named, not sliced from a future release.
    assert tuple(p.name for p in sorted(migrations.glob("*.sql")))==current
    for prefix in (legacy_four, legacy_three, legacy_two):
        pending=current[len(prefix):]
        with tempfile.TemporaryDirectory() as temp:
            old=Path(temp)
            for name in prefix:
                shutil.copyfile(migrations/name, old/name)
            with database(old) as db:
                ledger=sample()
                assert ledger["cycles"][0]["products"][0]["stock"] is not None
                assert call(db,"rb_open")["meta"]["revision"]==0
                assert call(db,"rb_save",dict(p_data=ledger,p_rev=0,p_restore=False))["revision"]==1
                snapshot=call(db,"rb_backup",dict(p_label="old inventory",p_rev=1))
                before=call(db,"rb_open")
                history=lambda: tuple(db("select name from robbit_meta.applied order by name;").splitlines())
                assert history()==prefix
                assert_migration_log(db(transaction(ADMIN)), already=prefix, staged=pending)
                assert history()==current
                assert_migration_log(db(transaction(ADMIN)), already=current)
                assert call(db,"rb_open")==before and call(db,"rb_snapshot",dict(p_id=snapshot))==ledger
                assert call(db,"rb_presence",dict(p_session="00000000-0000-4000-8000-000000009000",p_online=True))["members"][0]["online"]
                source="V2.9.0" if prefix==legacy_four else "V2.7.1" if prefix==legacy_three else "V2.4.x"
                print(f"PASS populated {source} database -> V3.0.0: {len(prefix)} immutable migrations, {len(pending)} new migrations, identical book and snapshot.")

    with database() as db:
        ledger=sample()
        assert not any(p.get("components") for p in ledger["cycles"][0]["products"])
        assert call(db,"rb_open")["meta"]["revision"]==0
        assert call(db,"rb_save",dict(p_data=ledger,p_rev=0,p_restore=False))["revision"]==1
        snapshot=call(db,"rb_backup",dict(p_label="V2.5.0 original",p_rev=1))
        before=call(db,"rb_open")
        assert_migration_log(db(transaction(ADMIN)), already=current)
        assert call(db,"rb_open")==before and call(db,"rb_snapshot",dict(p_id=snapshot))==ledger
        print("PASS V3.0.0: five immutable migrations, original book and snapshot unchanged until explicit conversion.")
