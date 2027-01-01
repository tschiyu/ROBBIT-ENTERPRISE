"""Disposable local PostgreSQL only. Auth users and auth.uid are test doubles."""

import os, sys, json, subprocess, uuid
from pathlib import Path
from contextlib import contextmanager

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from migrate import transaction

ADMIN = "00000000-0000-4000-8000-000000000001"
OTHER = "00000000-0000-4000-8000-000000000002"


def assert_migration_log(log, *, already=(), staged=()):
    """Require each migration's exact status, not a manually maintained count."""
    expected = sorted(
        [(name, f"Already applied: {name}") for name in already]
        + [(name, f"Staged: {name}") for name in staged]
    )
    expected = [message for _, message in expected]
    actual = [line.strip() for line in log.splitlines()
              if line.strip().startswith(("Already applied:", "Staged:"))]
    assert actual == expected, f"Unexpected migration log: expected {expected!r}; got {actual!r}"


@contextmanager
def database(migrations=ROOT / "supabase/migrations"):
    if os.environ.get("PGHOST") != "127.0.0.1":
        raise RuntimeError("Use a disposable PostgreSQL instance on 127.0.0.1 only.")
    name = "robbit_ci_" + uuid.uuid4().hex
    subprocess.run(["createdb", name], check=True)

    def query(sql, fail=None):
        p = subprocess.run(
            ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-d", name],
            input=sql,
            capture_output=True,
            text=True,
            encoding="utf-8",
        )
        if fail:
            assert p.returncode and fail in p.stderr, (p.stdout, p.stderr, fail)
        elif p.returncode:
            raise RuntimeError(p.stderr)
        return p.stdout.strip()

    try:
        query(f"""do $$ begin
        if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if;
        if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
        end $$;
        create schema auth;
        create table auth.users(id uuid primary key,email_confirmed_at timestamptz,email text,
          confirmation_sent_at timestamptz,raw_user_meta_data jsonb, banned_until timestamptz, deleted_at timestamptz);
        insert into auth.users(id,email_confirmed_at) values('{ADMIN}',now()),('{OTHER}',now());
        update auth.users set confirmation_sent_at=now(), email=case when id='{ADMIN}'
          then 'owner@example.test' else 'unassigned@example.test' end;
        create function auth.uid() returns uuid language sql stable as $$
          select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
        grant usage on schema auth to anon, authenticated;
        create table public.robbit_backups(id uuid primary key default gen_random_uuid(),
          user_id uuid not null references auth.users(id),created_at timestamptz not null default now(),
          label text not null,data jsonb not null);
        grant select,insert on public.robbit_backups to authenticated;
        insert into public.robbit_backups(user_id,label,data)
          values('{ADMIN}','既有快照','{{"schema":1,"active":null,"cycles":[]}}'),
                ('{OTHER}','其他帳號','{{"schema":1,"active":null,"cycles":[]}}');""")
        names = tuple(p.name for p in sorted(migrations.glob("*.sql")))
        assert_migration_log(query(transaction(ADMIN,migrations)), staged=names)
        assert_migration_log(query(transaction(ADMIN,migrations)), already=names)
        query(transaction(OTHER,migrations), "Administrator mismatch")
        yield query
    finally:
        subprocess.run(["dropdb", name], check=True)


RPC = {
    "rb_access": [],
    "rb_scope": ["p_action","p_cycle","p_member","p_ticket","p_code"],
    "rb_team": [],
    "rb_presence": ["p_session", "p_online"],
    "rb_review": ["p_request", "p_action"],
    "rb_open": [],
    "rb_save": ["p_data", "p_rev", "p_restore"],
    "rb_snapshots": [],
    "rb_backup": ["p_label", "p_rev"],
    "rb_snapshot": ["p_id"],
    "rb_issue": ["p_cycle", "p_customer", "p_proof", "p_days", "p_rev"],
    "rb_revoke": ["p_id"],
    "rb_statement": ["p_proof"],
}


def call(db, fn, args=None, who=ADMIN, fail=None):
    args = args or {}
    assert fn in RPC and set(args) == set(RPC[fn])

    def quote(x):
        if isinstance(x, dict):
            x = json.dumps(x, ensure_ascii=False)
        if x is None:
            return "NULL"
        return "'" + str(x).replace("'", "''") + "'"

    params = ",".join(quote(args[k]) for k in RPC[fn])
    role = (
        "set local role anon;"
        if not who
        else ("set local role authenticated;set local request.jwt.claim.sub=" + quote(who) + ";")
    )
    out = db(f"begin;{role} select to_jsonb(public.{fn}({params})); commit;", fail)
    return json.loads(out) if out and not fail else None


def sample():
    return json.loads(
        subprocess.check_output(
            [
                "node",
                "--input-type=module",
                "-e",
                r"""
import * as m from './model.js';
const x=m.demoCycle();delete x.demo;
x.name='冬季禮盒預購';
for (const [i,u] of x.customers.entries()) {
 u.name=['森野商行','星禾工作室','海岸小舖','南風商店'][i];
 u.phone='';u.note='private note';
}
for (const [i,o] of x.orders.entries()){
 o.id=(0xAB783010+i*13415).toString(16)+'-9012-4000-8875-001122334455';
 o.customerName=x.customers.find(u=>u.id===o.customerId).name;
 o.note='private order';o.payments.forEach(p=>p.note='private payment');
}
console.log(JSON.stringify(m.validate({schema:1,active:x.id,cycles:[x]})));
""",
            ],
            cwd=ROOT,
            text=True,
            encoding="utf8",
        )
    )
