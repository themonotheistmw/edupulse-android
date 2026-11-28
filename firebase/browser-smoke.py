from pathlib import Path
import re
s=Path('app/src/main/assets/index.html').read_text()
s=re.sub(r'<script\b[^>]*\bsrc="[^"]*"[^>]*>\s*</script>','',s)
mock="""<script>window.addEventListener('error',e=>{window.fixtureError=e.message});window.tailwind={};window.firebase={apps:[],initializeApp(){return{}},database(){return{}},auth(){return {setPersistence:async()=>{},onAuthStateChanged(fn){fn(null)}}}};firebase.auth.Auth={Persistence:{NONE:"none"}};</script>"""
s=s.replace('<head>','<head>'+mock,1)
test="""<script>
try {
if(window.fixtureError)throw Error(window.fixtureError);
state.user={uid:'fixture'};state.schoolId='TEST';state.studentId='s';state.role='parent';
state.school.students={s:{name:'Test pupil',className:'8th'}};
const main=document.createElement('main');document.body.append(main);
renderParentHome(main);
if(main.querySelectorAll('p[lang=ur]').length!==10)throw Error('Missing Urdu parent tiles');
state.role='teacher';state.diaryClass='8th';renderDiary(main);
const input=main.querySelector('#dCw');input.value='Fractions exercise';input.dispatchEvent(new Event('input'));renderDiary(main);
if(main.querySelector('#dCw').value!=='Fractions exercise')throw Error('Diary draft lost on refresh');
document.body.dataset.fixture='passed';
} catch(e){document.body.dataset.fixture=e.message;}
</script>"""
prefix, suffix = s.rsplit('</body>',1)
s = prefix + test + '</body>' + suffix
import subprocess
import tempfile
with tempfile.TemporaryDirectory() as folder:
    fixture = Path(folder) / 'school.html'
    fixture.write_text(s)
    result = subprocess.run(['google-chrome', '--headless', '--no-sandbox', '--disable-gpu',
        '--disable-background-networking', '--user-data-dir=' + folder + '/profile', '--dump-dom',
        fixture.as_uri()], timeout=30, capture_output=True, text=True, check=True)
    match = re.search(r'<body[^>]*data-fixture="([^"]*)"', result.stdout)
    if not match or match.group(1) != 'passed':
        raise RuntimeError(match.group(1) if match else 'Fixture did not complete')
    print('Parent Urdu navigation and diary refresh passed in Chrome.')
