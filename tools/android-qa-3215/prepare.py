import os,pathlib,re,zipfile,hashlib
P=pathlib.Path
for app,hsh in [('School','3f952780288c880499ce63ae011cfed38082910f1eb6253a0e525e353bdcc3e5'),('Founder','6412db586ffde176b990512e3db281e4cddb140cad8fbdda5694818859b0fd93')]:
 apk=next(P(os.environ['EDUPULSE_APK_DIR']).glob('EduPulse-'+app+'-*.apk'))
 assert hashlib.sha256(apk.read_bytes()).hexdigest()==hsh
 z=zipfile.ZipFile(apk)
 d=P('assets')/app;d.mkdir(exist_ok=True)
 html=z.read('assets/index.html').decode()
 html=re.sub(r'<link[^>]*https://[^>]+>','',html)
 html=re.sub(r'<script src="https://www.gstatic.com/[^"]+"></script>','',html)
 html=re.sub(r'const firebaseConfig = \{.*?\};','const firebaseConfig = {};',html,flags=re.S)
 assert 'apiKey:' not in html
 for ext,local in [('https://cdn.tailwindcss.com/3.4.17','ui-vendor/tailwind-3.4.17.js'),('https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js','ui-vendor/lucide-0.460.0.js'),('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js','ui-vendor/xlsx-0.20.3.js')]:
  html=html.replace(ext,local)
 html=html.replace('<head>','<head><script src="../fixture.js"></script>',1)
 html='<script src="../test.js"></script></body>'.join(html.rsplit('</body>',1))
 assert html.count('../test.js')==html.count('../fixture.js')==1
 (d/'index.html').write_text(html)
 for f in re.findall('<script src="([^"]+)"',html)+(['school-icon.png'] if app=='School' else []):
  if f.startswith('../'):continue
  assert ':' not in f
  (d/f).parent.mkdir(parents=True,exist_ok=True);(d/f).write_bytes(z.read('assets/'+f))
