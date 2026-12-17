"""Render the editable Traditional Chinese guide from the current acceptance test screenshots."""

import os, sys, base64, re, subprocess, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
import fitz
from release import ROOT, VERSION, guide_marker


def main():
    with tempfile.TemporaryDirectory() as tmp:
        shots = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(tmp) / "shots"
        if len(sys.argv) == 1:
            subprocess.run(
                [sys.executable, str(ROOT / "tests/browser_cloud.py"), str(shots)], check=True, cwd=ROOT
            )
        source = (ROOT / "scripts/manual.html").read_text(encoding="utf-8")
        if f"V{VERSION}" not in source:
            raise ValueError("Review and update manual copy first.")

        def data(m):
            p = ROOT / "assets/logo.webp" if m[1] == "logo" else shots / (m[1] + ".png")
            mime = "webp" if m[1] == "logo" else "png"
            return (
                'src="data:image/' + mime + ";base64," + base64.b64encode(p.read_bytes()).decode() + '"'
            )

        source = re.sub(r'src="shot:([a-z0-9-]+)"', data, source)
        temp = Path(tmp) / "guide.html"
        temp.write_text(source, encoding="utf8")
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.environ.get("ROBBIT_CHROMIUM"), args=["--no-sandbox", "--disable-gpu"]
            )
            page = browser.new_page()
            page.emulate_media(media="print")
            page.goto(temp.as_uri())
            page.evaluate("document.fonts.ready")
            pages = page.evaluate("""()=>[...document.querySelectorAll('section')].map((p,i)=>({
            title:p.querySelector('h1').innerText,
            space:Math.round(p.getBoundingClientRect().bottom-p.querySelector('main').getBoundingClientRect().bottom-70),
            overflow:[...p.querySelectorAll('main *')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>e.tagName),
            broken:[...p.querySelectorAll('img')].some(im=>!im.complete||!im.naturalWidth)
            }))""")
            print("Page clearance:", [p["space"] for p in pages])
            errors = [
                (i + 1, p) for i, p in enumerate(pages) if p["space"] < 0 or p["overflow"] or p["broken"]
            ]
            if errors:
                raise ValueError(errors)
            raw = page.pdf(prefer_css_page_size=True, print_background=True, tagged=True)
            browser.close()
        with fitz.open(stream=raw, filetype="pdf") as pdf:
            assert len(pdf) == len(pages) and "客戶" in pages[13]["title"]
            pdf.set_toc([[1, p["title"].replace("\n", " "), i + 1] for i, p in enumerate(pages)])
            pdf.set_metadata(
                dict(
                    title="ROBBIT ENTERPRISE V" + VERSION + "｜操作手冊",
                    author="ROBBIT ENTERPRISE",
                    subject="管理者與客戶對帳操作",
                )
            )
            raw = pdf.tobytes(garbage=4, deflate=True)
        # A PDF comment immediately before the startxref pointer preserves all object offsets.
        marker = raw.rindex(b"startxref")
        raw = raw[:marker] + guide_marker() + b"\n" + raw[marker:]
        with fitz.open(stream=raw, filetype="pdf") as check:
            assert not check.is_repaired and len(check) == len(pages)
            for i, p in enumerate(check):
                assert p.get_text().strip(), i
        (ROOT / "UserManual.pdf").write_bytes(raw)
        print("Rendered", len(pages), "pages,", len(raw), "bytes")


if __name__ == "__main__":
    main()
