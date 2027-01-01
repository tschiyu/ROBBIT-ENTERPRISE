import json, os, sys, subprocess, tempfile, unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import check_api, migrate, update, release


class Release(unittest.TestCase):
    def test_migration_log_exact_states(self):
        from testdb import assert_migration_log

        names = tuple(Path(p).name for p in release.MIGRATIONS)
        # Reproduce the V2.8.0 screenshot: 3 existing + 1 newly staged.
        log = "\n".join([*(f"Already applied: {n}" for n in names[:3]),
                         *(f"Staged: {n}" for n in names[3:])])
        self.assertEqual(log.count("Already applied:"), 3)
        assert_migration_log(log, already=names[:3], staged=names[3:])
        with self.assertRaisesRegex(AssertionError, "Unexpected migration log"):
            assert_migration_log(log, already=names, staged=names[3:])
        # Reject duplicate, missing, incorrect name, wrong status and order.
        lines = log.splitlines()
        for bad in ("\n".join(lines + [lines[-1]]),
                    "\n".join(lines[1:]),
                    log.replace(names[0], "wrong.sql"),
                    log.replace("Staged:", "Already applied:"),
                    "\n".join(reversed(lines))):
            with self.subTest(log=bad):
                with self.assertRaisesRegex(AssertionError, "Unexpected migration log"):
                    assert_migration_log(bad, already=names[:3], staged=names[3:])
        older = "\n".join([*(f"Already applied: {n}" for n in names[:2]),
                            *(f"Staged: {n}" for n in names[2:])])
        assert_migration_log(older, already=names[:2], staged=names[2:])
        replay = "\n".join(f"Already applied: {n}" for n in names)
        assert_migration_log(replay, already=names)
        fresh = "\n".join(f"Staged: {n}" for n in names)
        assert_migration_log(fresh, staged=names)

    def test_auth_diagnostics(self):
        from unittest.mock import MagicMock

        config = {"url": "https://example.test", "key": "fake-public-key"}
        for data, count in [
            ({"disable_signup": True, "mailer_autoconfirm": True}, 2),
            ({"disable_signup": False, "mailer_autoconfirm": False}, 0),
            ({}, 1),
        ]:
            opener = MagicMock()
            opener.open.return_value.__enter__.return_value = StringIO(json.dumps(data))
            output = StringIO()
            with redirect_stdout(output):
                check_api.verify_auth(opener, config)
            self.assertEqual(output.getvalue().count("::warning::"), count)
            self.assertNotIn(config["key"], output.getvalue())
            req = opener.open.call_args.args[0]
            self.assertEqual(req.get_method(), "GET")
            self.assertEqual(req.full_url, "https://example.test/auth/v1/settings")

    def test_browser_ci_runtime(self):
        # Changing this combination requires checking Playwright's native dependencies.
        workflow = (ROOT / ".github/workflows/pages.yml").read_text(encoding="utf8")
        verify = workflow.split("  verify:\n", 1)[1].split("\n  prepare:", 1)[0]
        self.assertIn("runs-on: ubuntu-24.04", verify)
        self.assertNotIn("runs-on: ubuntu-latest", workflow)
        checks = [
            "actions/setup-python@v6",
            "python-version: '3.12'",
            "python3 -m pip install playwright==1.56.0",
            "python3 -m playwright install --with-deps --only-shell chromium",
            "python3 tests/db_acceptance.py",
            "python3 tests/browser_cloud.py",
            "python3 tests/browser_e2e.py",
        ]
        indices = [verify.index(step) for step in checks]
        self.assertEqual(indices, sorted(indices))
        self.assertNotIn("PLAYWRIGHT_HOST_PLATFORM_OVERRIDE", workflow)
        self.assertNotIn("continue-on-error: true", workflow)

    def test_connection(self):
        url = "https://mockrobbitvtestabcde.supabase.co"
        good = "postgresql://postgres.mockrobbitvtestabcde:ab%40c%2Bd%25@aws-0-region.pooler.supabase.com:5432/postgres?sslmode=require"
        self.assertEqual(migrate.connection(good, url)["PGPASSWORD"], "ab@c+d%")
        for x, y in [
            ("5432", "6543"),
            ("sslmode=require", "sslmode=disable"),
            ("sslmode=require", "host=other"),
            ("mockrobbit", "badrobbit"),
            ("supabase.com", "supabase.com.example"),
        ]:
            with self.assertRaises(ValueError):
                migrate.connection(good.replace(x, y), url)

    def test_site(self):
        with tempfile.TemporaryDirectory() as d, patch.dict(
            os.environ,
            {
                "SUPABASE_URL": "https://mockrobbitvtestabcde.supabase.co",
                "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_12345678901234567890",
                "SUPABASE_DB_URL": "private-connection",
                "ROBBIT_ADMIN_UID": "private-user",
            },
        ):
            dest = Path(d) / "site"
            release.site(dest)
            self.assertEqual(
                {p.relative_to(dest).as_posix() for p in dest.rglob("*") if p.is_file()},
                set(release.SITE),
            )
            for name in release.SITE:
                data = (dest / name).read_bytes()
                self.assertNotIn(b"private-connection", data)
                self.assertNotIn(b"private-user", data)
            for bad in ["sb_secret_not_for_web", "service_role", ""]:
                os.environ["SUPABASE_PUBLISHABLE_KEY"] = bad
                with self.assertRaises(ValueError):
                    migrate.public_config()

    def test_zip(self):
        with tempfile.TemporaryDirectory() as d:
            release.package(Path(d))
            with ZipFile(next(Path(d).glob("*.zip"))) as zipfile:
                self.assertIsNone(zipfile.testzip())
                self.assertEqual(len(zipfile.namelist()), len(release.FILES) + 1)
                self.assertTrue(
                    all(
                        b"\r\n" in zipfile.read(n) for n in zipfile.namelist() if n.endswith(".bat")
                    )
                )

    def test_targets(self):
        self.assertEqual(update.DEFAULT, r"D:\_GitHub_Owner_WorkSpace\_ROBBIT-ENTERPRISE_Github")
        for s in [
            "https://github.com/owner/ROBBIT-ENTERPRISE.git",
            "git@github.com:owner/ROBBIT-ENTERPRISE.git",
        ]:
            self.assertEqual(update.repo_name(s), "owner/ROBBIT-ENTERPRISE")
        for s in [
            "https://github.com/owner/TravelBook",
            "https://other.test/owner/ROBBIT-ENTERPRISE",
        ]:
            with self.assertRaises(update.UpdateError):
                update.repo_name(s)

    def test_documentation_gate(self):
        with patch.object(release, "guide_marker", return_value=b"incorrect-old-source-marker"):
            with self.assertRaisesRegex(ValueError, "stale"):
                release.validate()
        with patch.object(release, "manifest", return_value={}):
            with self.assertRaisesRegex(ValueError, "release.json"):
                release.validate()

    def test_action_tracking(self):
        name, sha = "owner/ROBBIT-ENTERPRISE", "a" * 40
        calls = []

        def run(args, **kwargs):
            calls.append(args)
            return subprocess.CompletedProcess(
                args, 0, stdout=json.dumps([{"headSha": sha, "databaseId": 123}]).encode()
            )

        with patch("update.shutil.which", return_value="gh"), patch(
            "update.subprocess.run", side_effect=run
        ):
            update.watch(name, sha)
        self.assertIn(sha, calls[1])
        self.assertIn("123", calls[2])
        self.assertIn("--exit-status", calls[2])

    def test_version(self):
        self.assertEqual(update.version("export const VERSION='1.1.0', SCHEMA=1;"), (1, 1, 0))
        self.assertEqual(
            update.version((ROOT / "model.js").read_text(encoding="utf8")),
            tuple(map(int, release.VERSION.split("."))),
        )


class Updater(unittest.TestCase):
    def git(self, *args, folder=None):
        return subprocess.check_output(
            ["git", "-C", str(folder or self.repo), *args],
            text=True,
            encoding="utf8",
            stderr=subprocess.STDOUT,
        ).strip()

    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        tmp = Path(d.name)
        self.repo = tmp / "中文 本機"
        self.repo.mkdir()
        self.remote = tmp / "remote.git"
        self.git("init", "--bare", "-b", "main", str(self.remote))
        self.git("init", "-b", "main")
        self.git("config", "user.email", "test@example.test")
        self.git("config", "user.name", "ROBBIT Test")
        self.git("config", "core.autocrlf", "true")
        self.git("remote", "add", "origin", str(self.remote))
        for path in update.OBSOLETE:
            target = self.repo / path
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_text("old")
        (self.repo / "model.js").write_text("export const VERSION='1.1.0', SCHEMA=1;\n")
        (self.repo / ".gitignore").write_text(".env\n*.csv\n")
        (self.repo / "CNAME").write_text("example.test")
        (self.repo / ".env").write_text("keep-local-value")
        self.git("add", ".")
        self.git("commit", "-m", "existing")
        self.git("push", "-u", "origin", "main")
        self.base = self.git("rev-parse", "HEAD")
        self.instance = update.Repository(self.repo)

    def test_publish_and_cleanup(self):
        with redirect_stdout(StringIO()):
            head = update.publish(self.instance)
        self.assertEqual(head, self.git("rev-parse", "HEAD", folder=self.remote))
        self.assertEqual(self.base, self.git("rev-parse", "HEAD^"))
        self.assertFalse(self.git("status", "--porcelain"))
        self.assertEqual((self.repo / "CNAME").read_text(), "example.test")
        self.assertEqual((self.repo / ".env").read_text(), "keep-local-value")
        self.assertNotIn(".env", self.git("ls-files").splitlines())
        self.assertTrue((self.repo / "UserManual.pdf").exists())
        for path in update.OBSOLETE:
            self.assertFalse((self.repo / path).exists())
        with self.assertRaises(update.UpdateError):
            update.publish(self.instance)

    def test_dirty(self):
        (self.repo / "private.txt").write_text("must not stage")
        with self.assertRaises(update.UpdateError):
            update.publish(self.instance)
        self.assertEqual(self.base, self.instance.head())

    def test_ahead(self):
        self.git("commit", "--allow-empty", "-m", "keep me")
        with self.assertRaises(update.UpdateError):
            update.publish(self.instance)
        self.assertEqual(self.base, self.instance.remote_head())

    def test_fast_forward(self):
        other = self.repo.parent / "remote-copy"
        self.git("clone", str(self.remote), str(other))
        self.git(
            "-c",
            "user.name=Other",
            "-c",
            "user.email=other@example.test",
            "commit",
            "--allow-empty",
            "-m",
            "advance",
            folder=other,
        )
        self.git("push", "origin", "main", folder=other)
        self.assertNotEqual(self.instance.head(), self.instance.remote_head())
        self.assertEqual(self.instance.sync(), self.git("rev-parse", "HEAD", folder=other))

    def test_cancel(self):
        with patch.object(update, "repo_name", return_value="test/ROBBIT-ENTERPRISE"), patch.object(
            sys, "argv", ["update.py", str(self.repo)]
        ), patch("builtins.input", return_value="n"):
            self.assertEqual(update.main(), 0)
        self.assertEqual(self.instance.head(), self.base)

    def test_newer_remote(self):
        (self.repo / "model.js").write_text("export const VERSION='99.1.0';\n")
        self.git("commit", "-am", "future")
        self.git("push", "origin", "main")
        with self.assertRaises(update.UpdateError):
            update.publish(self.instance)

    def test_migration_guard(self):
        extra = self.repo / "supabase/migrations/20270000000000_other.sql"
        extra.parent.mkdir(exist_ok=True)
        extra.write_text("select 1;")
        self.git("add", "supabase")
        self.git("commit", "-m", "new db")
        self.git("push", "origin", "main")
        with self.assertRaises(update.UpdateError):
            update.publish(self.instance)

    def test_wrong_branch(self):
        self.git("switch", "-c", "feature")
        with self.assertRaises(update.UpdateError):
            update.publish(self.instance)
