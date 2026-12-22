import json, sys, time, uuid, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright
A='http://localhost:5000/api'; W='http://localhost:4200'; H=Path(__file__).parent; OUT=H/'out'; OUT.mkdir(exist_ok=True)
site=json.loads((H/'site.json').read_text()); tok=None; fails=[]
def api(m,p,b=None,raw=None,ct=None):
    d=raw if raw is not None else (json.dumps(b).encode() if b is not None else None)
    r=urllib.request.Request(A+p,d,method=m); r.add_header('Content-Type',ct or 'application/json')
    if tok: r.add_header('Authorization','Bearer '+tok)
    try:
        with urllib.request.urlopen(r,timeout=300) as x: t=x.read(); return json.loads(t) if t else None
    except urllib.error.HTTPError as e: print('HTTP',e.code,m,p,e.read()[:600]); raise
def imp(pid,kind,fc):
    b=uuid.uuid4().hex; body=''.join(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n' for k,v in (('kind',kind),('dryRun','false')))
    body+=f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{kind}.geojson"\r\nContent-Type: application/geo+json\r\n\r\n{json.dumps(fc)}\r\n--{b}--\r\n'
    r=api('POST',f'/projects/{pid}/imports',raw=body.encode(),ct='multipart/form-data; boundary='+b); print('import',kind,r['featureCount'],[i['message'] for i in r['issues']][:3])
now=lambda: time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())
tok=api('POST','/auth/login',{'email':'engineer@reticula.local','password':'change-me-dev-only'})['accessToken']
pts=[q for c in site['cands'] for q in (c['geometry']['coordinates'] if c['geometry']['type']=='LineString' else [c['geometry']['coordinates']])]+site['area']['coordinates'][0]+[site['cp']]
x0,x1,y0,y1=min(q[0] for q in pts)-3e-4,max(q[0] for q in pts)+3e-4,min(q[1] for q in pts)-3e-4,max(q[1] for q in pts)+3e-4
site['area']={'type':'Polygon','coordinates':[[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]]}
rules=api('GET','/system/rules'); print(rules)
pid=api('POST','/projects',{'name':'Sample township','rulesRef':'eskom/0.9.0','area':site['area'],'version':None})['id']; P=f'/projects/{pid}'
fc=lambda fs:{'type':'FeatureCollection','features':fs}
imp(pid,'stands',fc(site['stands'])); imp(pid,'buildings',fc([{**b,'properties':{'building':'house' if b['properties']['t']=='house' else 'retail'}} for b in site['buildings']])); imp(pid,'roads',fc(site['roads']))
bs=api('GET',P+'/buildings')['features']; print('buildings',len(bs))
form=api('GET',P+'/admd-form'); print('classes',[c['code'] for c in form['load_classes'] if c['usable']])
pos=lambda f:(lambda c:{'lon':c[0],'lat':c[1],'accuracyM':3})(f['geometry']['coordinates'][0][0] if f['geometry']['type']=='Polygon' else f['geometry']['coordinates'])
for i,b in enumerate(bs):
    sp=site['kva'].get('b'+(b['properties']['erf'] or ''),0)>5
    if i>=20: api('PUT',P+f"/buildings/{b['id']}/inspection",{'inspectionId':str(uuid.uuid4()),'action':'correct' if sp else 'confirm','type':'shop' if sp else 'house','position':pos(b),'capturedAt':now(),'version':b['properties']['version']})
    api('PUT',P+f"/buildings/{b['id']}/load",{'kind':'special','specialLoad':'shop','overrideKva':12,'overrideReason':'sample','version':None} if sp else {'kind':'residential','observations':{},'loadClass':'township_area','version':None})
for c in site['cands']: api('PUT',P+f'/candidates/{uuid.uuid4()}',{'kind':c['kind'],'geometry':c['geometry'],'notes':None,'version':None,'capturedAt':now()})
api('PUT',P+'/connection-point',{'location':{'type':'Point','coordinates':site['cp']},'voltageKv':11,'capacityKva':1000,'fault3PhKa':2.5,'fault1PhKa':2,'xOverR':5,'source':'Sample letter','receivedOn':'2026-12-01','version':None})
def check(n,ok,info=''):
    print('PASS' if ok else 'FAIL',n,info); ok or fails.append(n)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']); g=b.new_page(viewport={'width':1280,'height':860}); errs=[]; bad=[]
    g.on('pageerror',lambda e:errs.append(str(e)[:300])); g.on('console',lambda m:m.type=='error' and errs.append(m.text[:300])); g.on('response',lambda r:r.status>=400 and bad.append(f'{r.status} {r.request.method} {r.url}'))
    shot=lambda n:g.screenshot(path=OUT/f'{n}.jpg',type='jpeg',quality=70)
    T=lambda s:g.locator(s).inner_text(timeout=15000)
    g.goto(W+'/login'); g.fill('input[type=email]','engineer@reticula.local'); g.fill('input[type=password]','change-me-dev-only'); g.click('button[type=submit]'); g.wait_for_selector('.project',timeout=60000); shot('projects')
    g.locator('ul .project').first.click(); g.wait_for_selector('.rail'); g.wait_for_timeout(9000); shot('layout')
    check('project named in bar',T('header .project')=='Sample township'); check('layout badge done',g.locator('.rail a',has_text='Layout').locator('.state.done').count()==1); check('field badge 20',T('.rail a:has-text("Field") .state')=='20')
    g.click('.rail a:has-text("Field")'); g.wait_for_timeout(6000); g.click('button:has-text("Start with lowest")'); g.wait_for_timeout(800); g.click('app-building-panel .primary'); g.wait_for_timeout(4000); shot('field'); check('field badge follows the sync',T('.rail a:has-text("Field") .state')=='19'); check('inspection synced','All synced' in T('.sync'),T('.bar strong'))
    g.click('.rail a:has-text("Loads")'); g.wait_for_selector('.figures'); shot('loads'); check('loads listed',g.locator('tbody tr').count()>50,T('.grand').replace('\n',' '))
    g.click('.rail a:has-text("LV network")'); g.click('button:has-text("Build LV network")'); g.wait_for_selector('.feeder',timeout=60000); g.wait_for_timeout(4000); shot('network'); check('8 feeders',g.locator('.feeder').count()==8)
    g.click('.rail a:has-text("Design")'); g.click('button:has-text("Set up the first run")'); g.click('button:text-is("Run design")')
    t=time.time(); g.wait_for_selector('app-design-results',timeout=180000); g.wait_for_timeout(5000); shot('design'); check('design badge follows the run',g.locator('.rail a',has_text='Design').locator('.state').count()==1); check('progress gone',g.locator('app-job-progress .job').count()==0); check('design run',g.locator('.feeder').count()==8,f'{time.time()-t:.0f}s '+T('.title')); check('design checks tab',int(T('.tabs .count'))>=0)
    for i,n in ((1,'single-line'),(2,'profile'),(3,'schedules'),(0,'map')):
        g.locator('.views button').nth(i).click(); g.wait_for_timeout(700); shot(n)
    g.click('.tabs button:has-text("Checks")'); g.locator('.group').first.click(); shot('checks')
    g.click('.tabs button:has-text("Runs")'); g.click('summary:has-text("Optimise")'); g.fill('app-run-form input[type=number]','8'); g.click('button:text-is("Optimise")')
    t=time.time()
    try:
        g.wait_for_selector('app-compare-view',timeout=420000); g.wait_for_timeout(3000); shot('options'); check('optimise',True,f'{time.time()-t:.0f}s'); g.click('button:has-text("Adopt:")'); g.wait_for_function("document.querySelector('.title').innerText.includes('adopted')",timeout=60000); check('adopt',True,T('.title').replace('\n',' '))
    except Exception as e: shot('options-failed'); check('optimise',False,str(e)[:200]+' '+(T('app-job-progress') if g.locator('app-job-progress .job').count() else ''))
    g.click('.rail a:has-text("Documents")'); g.click('button:has-text("Generate all")'); 
    try: g.wait_for_selector('app-documents-panel tbody tr',timeout=180000); shot('documents'); check('documents',g.locator('tbody tr').count()>=9,str(g.locator('tbody tr').count()))
    except Exception as e: shot('documents-failed'); check('documents',False,str(e)[:200])
    g.click('.rail a:has-text("Sign-off")'); g.wait_for_timeout(2500); shot('signoff')
    print('page errors',list(dict.fromkeys(errs))[:12]); print('bad responses',list(dict.fromkeys(bad))[:12]); b.close()
print('RESULT','FAILED '+str(fails) if fails else 'ALL PASS'); sys.exit(bool(fails))
