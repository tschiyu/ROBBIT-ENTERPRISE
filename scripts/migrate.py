"""Atomic, append-only SQL deployment to the configured Supabase project."""

import hashlib, os, re, subprocess, sys, uuid
from pathlib import Path
from urllib.parse import urlsplit, parse_qs, unquote

ROOT = Path(__file__).resolve().parents[1]


def public_config():
    url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "").strip()
    if not re.fullmatch(r"https://[a-z0-9]{10,40}\.supabase\.co", url):
        raise ValueError("Check SUPABASE_URL (standard project URL).")
    if not re.fullmatch(r"sb_publishable_[a-zA-Z0-9_-]{16,240}", key):
        raise ValueError("Only a Supabase publishable key can go in the site.")
    return {"url": url, "key": key}


def connection(uri, url):
    u = urlsplit(uri)
    ref = urlsplit(url).hostname.split(".")[0]
    user, host = unquote(u.username or ""), u.hostname or ""
    pool = re.fullmatch(r"[a-z0-9-]+\.pooler\.supabase\.com", host) and user == "postgres." + ref
    direct = host == "db." + ref + ".supabase.co" and user == "postgres"
    if (
        u.scheme not in {"postgres", "postgresql"}
        or not (pool or direct)
        or u.port not in {None, 5432}
        or u.path != "/postgres"
        or u.fragment
        or not u.password
        or any(x in u.password for x in ("@", "[", "]", " "))
        or re.search(r"%(?![0-9a-fA-F]{2})", u.password)
        or (
            u.query
            and parse_qs(u.query, keep_blank_values=True, strict_parsing=True)
            != {"sslmode": ["require"]}
        )
    ):
        raise ValueError(
            "Check matching project, session port 5432, encoded password and sslmode=require."
        )
    # Never put a secret URI in the process command line or diagnostic output.
    return dict(
        PGHOST=host,
        PGUSER=user,
        PGPASSWORD=unquote(u.password),
        PGDATABASE="postgres",
        PGPORT="5432",
        PGSSLMODE="require",
        PGCONNECT_TIMEOUT="15",
        PGCLIENTENCODING="UTF8",
    )


def transaction(uid, folder=ROOT / "supabase/migrations"):
    uid = str(uuid.UUID(uid))
    files = sorted(folder.glob("*.sql"))
    if not files:
        raise ValueError("No SQL migrations.")
    sql = [
        r"""BEGIN;
SET LOCAL lock_timeout='20s';
SET LOCAL statement_timeout='90s';
SELECT pg_advisory_xact_lock(778215920);
CREATE SCHEMA IF NOT EXISTS robbit_meta;
REVOKE ALL ON SCHEMA robbit_meta FROM PUBLIC,anon,authenticated;
CREATE TABLE IF NOT EXISTS robbit_meta.applied (
 name text PRIMARY KEY, digest text NOT NULL, applied_at timestamptz DEFAULT now());
REVOKE ALL ON robbit_meta.applied FROM PUBLIC,anon,authenticated;""",
        f"""DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM auth.users
           WHERE id='{uid}' AND email_confirmed_at IS NOT NULL) THEN
           RAISE EXCEPTION 'Administrator must be a confirmed Auth user'; END IF; END $$;""",
    ]
    for path in files:
        name = path.name
        body = path.read_text(encoding="utf-8")
        if not re.fullmatch(r"[0-9]{14}_[a-z0-9_]+\.sql", name) or re.search(
            r"(?im)^\s*(?:\\|(?:begin|rollback|commit)\s*;)", body
        ):
            raise ValueError("Unexpected SQL filename or transaction control.")
        digest = hashlib.sha256(body.encode()).hexdigest()
        sql.append(rf"""DO $$ BEGIN IF EXISTS(SELECT 1 FROM robbit_meta.applied
         WHERE (name='{name}' AND digest<>'{digest}') OR (name>'{name}' AND
           NOT EXISTS (SELECT 1 FROM robbit_meta.applied WHERE name='{name}'))) THEN
         RAISE EXCEPTION 'Changed or out-of-order migration: {name}'; END IF; END $$;
SELECT EXISTS(SELECT 1 FROM robbit_meta.applied WHERE name='{name}') AS applied \gset
\if :applied
\echo Already applied: {name}
\else
{body}
INSERT INTO robbit_meta.applied(name,digest) VALUES('{name}','{digest}');
\echo Staged: {name}
\endif""")
    sql.append(f"""DO $$ BEGIN IF (SELECT count(*) FROM robbit_meta.applied)<>{len(files)}
        THEN RAISE EXCEPTION 'Unexpected migration history'; END IF; END $$;
INSERT INTO robbit_private.administrator(owner_id) VALUES('{uid}') ON CONFLICT DO NOTHING;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM robbit_private.administrator WHERE owner_id='{uid}')
   THEN RAISE EXCEPTION 'Administrator mismatch. No ownership transfer performed.'; END IF; END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;""")
    return "\n".join(sql) + "\n"


if __name__ == "__main__":
    try:
        params = connection(os.environ.get("SUPABASE_DB_URL", ""), public_config()["url"])
        body = transaction(os.environ.get("ROBBIT_ADMIN_UID", "").strip())
    except (ValueError, TypeError, UnicodeError):
        sys.exit(
            "Check SUPABASE_DB_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, ROBBIT_ADMIN_UID and SQL files."
        )
    result = subprocess.run(
        ["psql", "-Xq", "-v", "ON_ERROR_STOP=1"], input=body, text=True, env={**os.environ, **params}
    )
    if result.returncode:
        sys.exit("Database transaction failed. Pages deployment stopped.")
    print("ROBBIT migrations and administrator verified.")
