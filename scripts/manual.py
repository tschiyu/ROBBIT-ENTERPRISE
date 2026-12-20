"""Build the user-facing PDF from editable HTML and sanitized acceptance examples.
With no argument, capture screenshots in the isolated cloud acceptance fixture.
With a screenshot directory, reuse verified examples for unchanged screens.
"""
import re,sys,subprocess,tempfile,html
from pathlib import Path
import fitz
from release import ROOT, VERSION, guide_marker

def main():
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        shots=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else tmp/'shots'
        if len(sys.argv)==1:
            subprocess.run([sys.executable,str(ROOT/'tests/browser_cloud.py'),str(shots)],check=True,cwd=ROOT)
        source=(ROOT/'scripts/manual.html').read_text(encoding='utf8')
        assert 'V'+VERSION in source
        css=re.search(r'<style>(.*?)</style>',source,re.S).group(1)
        sections=re.findall(r'<section data-ch="([^"]+)">(.*?)</section>',source,re.S)
        titles=[]
        raw_path=tmp/'guide.pdf'
        writer=fitz.DocumentWriter(str(raw_path))
        for i,(chapter,section) in enumerate(sections):
            section=re.sub(r'src="shot:([a-z0-9-]+)"',lambda m:'src="'+m[1]+'.png"',section)
            title=re.search(r'<h1>(.*?)</h1>',section,re.S).group(1)
            titles.append(title)
            intro='<p style="font-size:10pt;font-weight:bold;color:#44695a;margin:0 0 13pt">ROBBIT ENTERPRISE　｜　'+html.escape(chapter)+'</p>'
            story=fitz.Story(html= intro+section,user_css=css,archive=fitz.Archive(str(shots)))
            page=writer.begin_page(fitz.paper_rect('a4'))
            more,filled=story.place(fitz.Rect(40,38,555,796))
            if more:
                writer.end_page();writer.close()
                raise ValueError(f'Page {i+1} overflow: {title} {filled}')
            story.draw(page);writer.end_page()
            print(i+1,title,'clearance',round(796-filled[3]))
        writer.close()
        with fitz.open(raw_path) as pdf:
            for i,page in enumerate(pdf):
                page.draw_line((40,805),(555,805),color=(.82,.87,.83),width=.7)
                page.insert_text((40,821),'ROBBIT ENTERPRISE  /  V'+VERSION,fontsize=9,color=(.25,.38,.31))
                page.insert_text((515,821),f'{i+1:02d} / {len(pdf):02d}',fontsize=9,color=(.25,.38,.31))
            pdf.set_toc([[1,t,i+1] for i,t in enumerate(titles)])
            pdf.set_metadata(dict(title='ROBBIT ENTERPRISE V'+VERSION+' 使用者操作手冊',author='ROBBIT ENTERPRISE',subject='日常操作與客戶查帳'))
            # Preserve original CJK font glyph mapping, avoid potentially unsafe CFF subsetting.
            raw=pdf.tobytes(garbage=4,deflate=True)
        marker=raw.rindex(b'startxref')
        raw=raw[:marker]+guide_marker()+b'\n'+raw[marker:]
        with fitz.open(stream=raw,filetype='pdf') as check:
            assert not check.is_repaired and len(check)==len(sections)
            assert all(p.get_text().strip() for p in check)
            assert '全部既有訂單' in check[6].get_text()
        (ROOT/'UserManual.pdf').write_bytes(raw)
        print('Rendered',len(sections),'pages',len(raw),'bytes')
if __name__=='__main__': main()
