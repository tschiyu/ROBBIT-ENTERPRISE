"""Reproducible distribution, guide/version gate and allowlisted Pages output."""

from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib, json, re, sys, shutil
from migrate import public_config

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf8"))["version"]
DOCS = ["README.md", "DEPLOYMENT.md", "RELEASE_NOTE.md", "TEST_REPORT.md"]
ASSETS = [
    "assets/" + name
    for name in (
        "icon-180.png",
        "icon-192.png",
        "icon-512.png",
        "logo.webp",
        "blackbeans.webp",
        "candy.webp",
        "peanut.webp",
        "peas.webp",
        "spicy.webp",
    )
]
UI = [
    "index.html",
    "customer.html",
    "style.css",
    "enterprise.css",
    "model.js",
    "storage.js",
    "app.js",
    "customer.js",
    "cloud.js",
    "accounts.js",
    "session.js",
    "sw.js",
    "manifest.webmanifest",
    "config.js",
] + ASSETS
SITE = UI + ["UserManual.pdf"]
TOOLS = [
    ".github/workflows/pages.yml",
    ".gitattributes",
    ".gitignore",
    "package.json",
    "start-local.bat",
    "update.bat",
    "scripts/migrate.py",
    "scripts/update.py",
    "scripts/release.py",
    "scripts/check_api.py",
    "scripts/manual.py",
    "scripts/manual.html",
    "tests/model.test.js",
    "tests/storage.test.js",
    "tests/cloud.test.js",
    "tests/accounts.test.js",
    "tests/operations.test.js",
    "tests/render.test.js",
    "tests/testdb.py",
    "tests/browser_e2e.py",
    "tests/browser_cloud.py",
    "tests/db_acceptance.py",
    "tests/test_release.py",
]
MIGRATIONS = [
    "supabase/migrations/20261217000100_ledger.sql",
    "supabase/migrations/20261217000200_team.sql",
    "supabase/migrations/20261218000100_presence.sql",
    "supabase/migrations/20261223000100_deliveries.sql",
    "supabase/migrations/20270101000100_cycle_access.sql",
]
FILES = sorted(SITE + DOCS + TOOLS + MIGRATIONS)
LOCK = "release.json"
BINARY = {".png", ".webp", ".pdf"}


def normalized(name, root=ROOT):
    path = root / name
    if path.is_symlink() or not path.is_file() or path.resolve() != path.absolute():
        raise ValueError("Missing or redirected file: " + name)
    raw = path.read_bytes()
    if path.suffix not in BINARY:
        raw = raw.replace(b"\r\n", b"\n")
    return raw


def digest(name, root=ROOT):
    return hashlib.sha256(normalized(name, root)).hexdigest()


def guide_marker():
    sources = sorted(
        UI
        + MIGRATIONS
        + [
            "scripts/manual.html",
            "scripts/manual.py",
            "scripts/update.py",
            "update.bat",
            "scripts/migrate.py",
            "tests/browser_cloud.py",
            ".github/workflows/pages.yml",
            "tests/testdb.py",
        ]
    )
    summary = hashlib.sha256("".join(digest(n) for n in sources).encode()).hexdigest()
    return ("% ROBBIT UserManual V" + VERSION + " " + summary).encode()


def manifest():
    return {"version": VERSION, "sha256": {name: digest(name) for name in FILES}}


def validate(seal=False):
    if not re.fullmatch(r"\d+\.\d+\.\d+", VERSION):
        raise ValueError("Version format")
    if (
        sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / "supabase/migrations").glob("*.sql"))
        != MIGRATIONS
    ):
        raise ValueError("Review and list all SQL migrations before packaging.")
    for name in DOCS:
        if "V" + VERSION not in normalized(name).decode().splitlines()[0]:
            raise ValueError("Update documentation for this version: " + name)
    if not re.search(
        r"\bconst\s+VERSION\s*=\s*['\"]" + re.escape(VERSION) + "['\"]", normalized("model.js").decode()
    ):
        raise ValueError("Model version mismatch")
    if ("robbit-v" + VERSION).encode() not in normalized("sw.js"):
        raise ValueError("Service worker version mismatch")
    if ("V" + VERSION).encode() not in normalized("update.bat"):
        raise ValueError("Batch version mismatch")
    if normalized("config.js").strip() != b"export const config = null;":
        raise ValueError("Only the offline config belongs in source control.")
    pdf = normalized("UserManual.pdf")
    if (
        not pdf.startswith(b"%PDF-")
        or guide_marker() not in pdf[-1024:]
        or not pdf.rstrip().endswith(b"%%EOF")
    ):
        raise ValueError("UserManual.pdf is missing or stale. Update the guide and regenerate.")
    for name in ("app.js", "customer.js"):
        if b"./UserManual.pdf" not in normalized(name):
            raise ValueError("Missing help link")
    for name in SITE:
        if name != "sw.js" and ("'./" + name + "'").encode() not in normalized("sw.js"):
            raise ValueError("Cache missing " + name)
    actual = manifest()
    if seal:
        (ROOT / LOCK).write_text(
            json.dumps(actual, indent=2, ensure_ascii=False) + "\n", encoding="utf8"
        )
    elif json.loads(normalized(LOCK)) != actual:
        raise ValueError("Release content differs from release.json. Check files before resealing.")


def package(directory):
    validate()
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"ROBBIT_ENTERPRISE_V{VERSION}.zip"
    with ZipFile(path, "w", compression=ZIP_DEFLATED, compresslevel=9) as z:
        for name in sorted(FILES + [LOCK]):
            data = normalized(name)
            if name.endswith(".bat"):
                data = data.replace(b"\n", b"\r\n")
            z.writestr("ROBBIT-ENTERPRISE_V" + VERSION + "/" + name, data)
    with ZipFile(path) as z:
        if z.testzip():
            raise ValueError("Corrupt ZIP")
    print(path)


def site(directory):
    validate()
    config = public_config()
    directory.mkdir(parents=True, exist_ok=False)
    for name in SITE:
        target = directory / name
        target.parent.mkdir(parents=True, exist_ok=True)
        if name == "config.js":
            target.write_text("export const config = " + json.dumps(config) + ";\n", encoding="utf8")
        elif name == "sw.js":
            # A re-deploy that only rotates the public key also gets a new PWA cache.
            suffix = hashlib.sha256(json.dumps(config, sort_keys=True).encode()).hexdigest()[:16]
            original = "robbit-v" + VERSION
            target.write_text(
                normalized(name).decode().replace(original, original + "-" + suffix), encoding="utf8"
            )
        else:
            shutil.copyfile(ROOT / name, target)
    # Public config and static resources only. Never include source, tests or credentials.
    print("Pages site ready:", len(SITE), "files")


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else "check"
    dest = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "dist"
    if command == "zip":
        package(dest)
    elif command == "site":
        site(dest)
    elif command in ["check", "seal"]:
        validate(command == "seal")
        print("ROBBIT V" + VERSION + " documentation, assets and checksums OK")
    else:
        sys.exit("Use check, seal, site or zip")
