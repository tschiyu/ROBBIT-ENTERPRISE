"""Safe update from an extracted ROBBIT release. Requires a clean main checkout."""

from pathlib import Path
import argparse, re, subprocess, sys, shutil, json, time, webbrowser
import release

ROOT = release.ROOT
VERSION = release.VERSION
DEFAULT = r"D:\_GitHub_Owner_WorkSpace\_ROBBIT-ENTERPRISE_Github"
OBSOLETE = [".github/workflows/browser.yml", "supabase/schema.sql", "tests/v11.test.js"]


class UpdateError(RuntimeError):
    pass


class Repository:
    def __init__(self, path):
        self.path = path.resolve()
        if Path(self.git("rev-parse", "--show-toplevel").strip()).resolve() != self.path:
            raise UpdateError("Select the root of the Git working directory.")
        self.remote = self.git("remote", "get-url", "--all", "origin").splitlines()
        push = self.git("remote", "get-url", "--push", "--all", "origin").splitlines()
        if len(self.remote) != 1 or self.remote != push:
            raise UpdateError("origin must have one identical fetch/push URL; review Git configuration.")

    def git(self, *args, capture=True):
        # Git emits UTF-8 repository text. Capture bytes to avoid the Windows
        # locale-dependent subprocess reader (CP950 on Traditional Chinese PCs).
        result = subprocess.run(
            ["git", "--no-pager", "-C", str(self.path), *args], check=True, capture_output=capture
        )
        if not capture:
            return ""
        try:
            return result.stdout.decode("utf-8", errors="strict")
        except (UnicodeDecodeError, AttributeError) as exc:
            # Fail closed: never use lossy text to verify paths, refs or versions.
            raise UpdateError(
                "Cannot decode Git output as UTF-8 ("
                + args[0]
                + "). Update stopped; inspect repository encoding."
            ) from exc

    def head(self):
        return self.git("rev-parse", "HEAD").strip()

    def remote_head(self):
        lines = self.git("ls-remote", "--exit-code", "origin", "refs/heads/main").splitlines()
        if len(lines) != 1 or len(lines[0].split()) != 2 or lines[0].split()[1] != "refs/heads/main":
            raise UpdateError("Cannot verify the live origin/main reference.")
        return lines[0].split()[0]

    def fetch(self):
        # '+' updates only the remote-tracking reference, never the local branch.
        self.git(
            "fetch", "--no-tags", "origin", "+refs/heads/main:refs/remotes/origin/main", capture=False
        )
        sha = self.git("rev-parse", "refs/remotes/origin/main").strip()
        if self.remote_head() != sha:
            raise UpdateError("GitHub main changed during fetch; run again.")
        return sha

    def check_branch(self):
        if self.git("branch", "--show-current").strip() != "main":
            raise UpdateError("Switch to main first (detached HEAD is not supported).")
        for name in (
            "MERGE_HEAD",
            "CHERRY_PICK_HEAD",
            "REVERT_HEAD",
            "rebase-merge",
            "rebase-apply",
            "sequencer",
            "BISECT_START",
        ):
            path = Path(self.git("rev-parse", "--git-path", name).strip())
            if not path.is_absolute():
                path = self.path / path
            if path.exists():
                raise UpdateError("Git operation in progress: " + name)
        if any(
            x and (x[0] == "S" or x[0].islower()) for x in self.git("ls-files", "-v", "-z").split("\0")
        ):
            raise UpdateError(
                "Hidden/skip-worktree tracked files detected; disable sparse checkout or hidden index flags first."
            )

    def status(self):
        return self.git("status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none")

    def clean(self):
        self.check_branch()
        if self.status().strip():
            raise UpdateError(
                "Working tree not clean (including untracked files). Back up or resolve changes before continuing."
            )

    def equal(self, sha):
        self.clean()
        if self.head() != sha or self.remote_head() != sha:
            raise UpdateError("Local HEAD or live origin/main changed; no release files will be copied.")

    def sync(self):
        self.clean()
        sha = self.fetch()
        self.clean()
        local = self.head()
        if local != sha:
            result = subprocess.run(
                ["git", "-C", str(self.path), "merge-base", "--is-ancestor", local, sha]
            )
            if result.returncode != 0:
                raise UpdateError(
                    "Local main is ahead of or diverged from GitHub. No automatic reset, rebase, stash or push. Review commits first."
                )
            # --no-overwrite-ignore prevents the merge silently replacing ignored files.
            self.git("merge", "--ff-only", "--no-overwrite-ignore", sha, capture=False)
        self.equal(sha)
        print("[PASS] Local HEAD = GitHub origin/main = " + sha)
        print("[PASS] Working tree clean; synchronized tracked content.")
        return sha


def version(text):
    if not isinstance(text, str):
        raise UpdateError("Cannot read app version: missing Git text output.")
    m = re.search(r"\bconst\s+VERSION\s*=\s*['\"](\d+)\.(\d+)\.(\d+)['\"]", text)
    if not m:
        raise UpdateError("Cannot identify app version in model.js. Sync-only remains available.")
    return tuple(map(int, m.groups()))


def preflight(repo, paths, base):
    managed = {p.as_posix() for p in paths}
    tracked = set(repo.git("ls-files", "-z").split("\0")) - {""}
    if any(p.startswith("supabase/migrations/") and p not in managed for p in tracked):
        raise UpdateError(
            "GitHub contains additional migrations not in this ZIP. Obtain the latest release."
        )
    remote_version = version(repo.git("show", base + ":model.js"))
    release_version = version((ROOT / "model.js").read_text(encoding="utf-8"))
    if release_version != tuple(map(int, VERSION.split("."))):
        raise UpdateError("ZIP version mismatch.")
    if release_version <= remote_version:
        raise UpdateError(
            "ZIP version is not newer than GitHub ("
            + ".".join(map(str, remote_version))
            + "). Use sync-only or obtain a newer ZIP."
        )
    for rel in paths:
        src = ROOT / rel
        dst = repo.path / rel
        name = rel.as_posix()
        if not src.is_file() or src.is_symlink():
            raise UpdateError("Missing/unsafe release file: " + name)
        if (
            dst.resolve() != dst.absolute()
            or dst.is_symlink()
            or any(p.is_symlink() for p in dst.parents if p != repo.path.parent)
        ):
            raise UpdateError("Refusing symlink: " + name)
        if dst.exists() and (name not in tracked or not dst.is_file()):
            raise UpdateError("Untracked/ignored file or directory collides with release: " + name)
        if name.startswith("supabase/migrations/") and name in tracked:
            old = subprocess.run(
                ["git", "-C", str(repo.path), "show", base + ":" + name], capture_output=True, check=True
            ).stdout
            if old.replace(b"\r\n", b"\n") != src.read_bytes().replace(b"\r\n", b"\n"):
                raise UpdateError("Existing migration differs: " + name)
    return tracked


def ensure_remote(repo, base):
    if repo.remote_head() != base:
        raise UpdateError(
            "GitHub main changed since synchronization. Stop; local changes are retained. Review and reconcile on the latest main."
        )


def repo_name(url):
    # Support both Git for Windows HTTPS (incl. login@) and GitHub SSH.
    m = re.fullmatch(
        r"(?i)(?:https://(?:[^/@]+@)?github\.com/|git@github\.com:|ssh://git@github\.com/)([a-z0-9_.-]+)/([a-z0-9_.-]+)/?",
        url,
    )
    if not m:
        raise UpdateError("origin must be a GitHub repository.")
    slug = re.sub(r"(?i)\.git$", "", m[2])
    if not re.fullmatch(r"(?i)_?robbit[-_]enterprise(?:[-_]github)?", slug):
        raise UpdateError("origin does not identify ROBBIT-ENTERPRISE.")
    return m[1] + "/" + slug


def watch(name, commit):
    url = "https://github.com/" + name + "/actions"
    print("GitHub Actions:", url)
    print("Push starts the workflow. Deployment is complete only when Deploy Pages succeeds.")
    if (
        shutil.which("gh")
        and subprocess.run(
            ["gh", "auth", "status", "--hostname", "github.com"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        ).returncode
        == 0
    ):
        try:
            for i in range(12):
                result = subprocess.run(
                    [
                        "gh",
                        "run",
                        "list",
                        "--repo",
                        name,
                        "--commit",
                        commit,
                        "--workflow",
                        "pages.yml",
                        "--event",
                        "push",
                        "--json",
                        "databaseId,headSha",
                        "--limit",
                        "3",
                    ],
                    capture_output=True,
                    timeout=20,
                )
                if result.returncode:
                    break
                run = next((r for r in json.loads(result.stdout) if r["headSha"] == commit), None)
                if run:
                    print("Watching:", url + "/runs/" + str(run["databaseId"]), flush=True)
                    code = subprocess.run(
                        [
                            "gh",
                            "run",
                            "watch",
                            str(run["databaseId"]),
                            "--repo",
                            name,
                            "--interval",
                            "8",
                            "--exit-status",
                        ],
                        timeout=1800,
                    ).returncode
                    if code:
                        raise UpdateError(
                            "Push succeeded. Workflow failed or monitoring stopped. Check the Actions run."
                        )
                    print("[PASS] GitHub Actions completed successfully.")
                    return
                time.sleep(4)
        except (subprocess.TimeoutExpired, ValueError, OSError):
            pass
    print("Push verified. Deployment status unconfirmed. Open the Actions run for this commit.")
    if sys.platform == "win32":
        webbrowser.open(url)


def publish(repo):
    release.validate()
    paths = [Path(s) for s in release.FILES + [release.LOCK]]
    base = repo.sync()
    tracked = preflight(repo, paths, base)
    obsolete = sorted(tracked.intersection(OBSOLETE))
    for name in obsolete:
        p = repo.path / name
        if p.resolve() != p.absolute() or not p.is_file():
            raise UpdateError("Check obsolete file: " + name)
    repo.equal(base)
    print("[STEP] Copying verified files and removing obsolete tracked paths.")
    for rel in paths:
        dst = repo.path / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / rel, dst)
    if obsolete:
        repo.git("rm", "--", *obsolete, capture=False)
    allowed = {p.as_posix() for p in paths} | set(obsolete)
    retained = sorted(tracked - allowed)
    if retained:
        print("Other tracked files kept:", len(retained))
    ensure_remote(repo, base)
    repo.git("add", "--", *[p.as_posix() for p in paths], capture=False)
    repo.git("diff", "--cached", "--stat", capture=False)
    repo.check_branch()
    if repo.head() != base:
        raise UpdateError("Local HEAD changed during update.")
    staged = set(repo.git("diff", "--cached", "--no-renames", "--name-only", "-z").split("\0")) - {""}
    if (
        not staged
        or not staged <= allowed
        or repo.git("diff", "--name-only", "-z").strip("\0")
        or repo.git("ls-files", "--others", "--exclude-standard", "-z").strip("\0")
    ):
        raise UpdateError("Unexpected staged, unstaged or untracked changes. Inspect working tree.")
    ensure_remote(repo, base)
    repo.git("commit", "-m", f"Release ROBBIT ENTERPRISE V{VERSION}", capture=False)
    commit = repo.head()
    if repo.git("rev-parse", "HEAD^").strip() != base:
        raise UpdateError("Unexpected commit parent.")
    changed = set(repo.git("diff", "--no-renames", "--name-only", "-z", base, commit).split("\0")) - {""}
    if not changed <= allowed:
        raise UpdateError("Unexpected files in commit. Inspect before pushing.")
    for rel in paths:
        name = rel.as_posix()
        if release.digest(name, repo.path) != release.digest(name):
            raise UpdateError("Copied content differs: " + name)
    repo.clean()
    ensure_remote(repo, base)
    print("[STEP] Non-force push to origin/main.")
    repo.git("-c", "push.followTags=false", "push", "origin", commit + ":refs/heads/main", capture=False)
    if repo.fetch() != commit:
        raise UpdateError("Remote has advanced. Check GitHub history.")
    repo.equal(commit)
    print("[PASS] Local HEAD = GitHub main:", commit)
    return commit


def main():
    parser = argparse.ArgumentParser(description="ROBBIT release updater")
    parser.add_argument("target", nargs="?")
    parser.add_argument("--sync-only", action="store_true")
    args = parser.parse_args()
    answer = args.target or input(f"Git working directory [{DEFAULT}]: ").strip().strip('"') or DEFAULT
    target = Path(answer).resolve()
    if not (target / ".git").exists():
        raise UpdateError("Select the existing repository root containing .git.")
    if not args.sync_only and (target == ROOT or target in ROOT.parents or ROOT in target.parents):
        raise UpdateError("Extract the release to a different directory outside the repository.")
    repo = Repository(target)
    name = repo_name(repo.remote[0])
    print("Target:", target, "\nOrigin:", name, "\nBranch: main")
    if args.sync_only:
        print("Plan: fetch and fast-forward only.")
    else:
        print(
            "Plan: verify ZIP -> fast-forward -> copy -> remove retired files -> commit -> push -> Actions"
        )
        print("Retired paths (tracked only):", ", ".join(OBSOLETE))
    if input("Execute all steps? [y/N] ").strip().lower() != "y":
        print("Cancelled.")
        return 0
    if args.sync_only:
        repo.sync()
        return 0
    commit = publish(repo)
    watch(name, commit)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError, EOFError) as e:
        print("Update stopped:", e)
        if isinstance(e, subprocess.CalledProcessError) and e.stderr:
            print(
                re.sub(
                    r"https://[^/\s]*@", "https://", e.stderr.decode("utf8", errors="replace")
                ).strip()
            )
        sys.exit(1)
