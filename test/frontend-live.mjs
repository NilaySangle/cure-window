// Opt-in genuine loopback browser journey; no paid provider requests.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
const e=process.env,base=e.CURE_APP_URL??'http://127.0.0.1:3822';
if(e.CURE_AUTHORIZED_SYNTHETIC_STACK!=='yes'||!['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname))throw Error('Authorized disposable loopback stack required');
if(!e.CURE_PLAYWRIGHT_MODULE||!e.CURE_TEST_SHORT_RULE||!e.CURE_SCREENSHOT_DIR)throw Error('Browser module, isolated short rule and private screenshot directory required');
const {chromium}=await import(e.CURE_PLAYWRIGHT_MODULE);
const browser=await chromium.launch({headless:true,...(e.CURE_CHROME_EXECUTABLE?{executablePath:e.CURE_CHROME_EXECUTABLE}:{})});
const report={checks:[],screens:[],errors:[],timings:[],caseId:null};const screenshots=e.CURE_SCREENSHOT_DIR;await mkdir(screenshots,{recursive:true,mode:0o700});
async function ready(page){await page.waitForFunction(()=>document.querySelector('main')?.getAttribute('aria-busy')==='false');await page.getByRole('button',{name:'Refresh records',exact:true}).waitFor();}
async function signIn(role){const context=await browser.newContext({viewport:{width:1440,height:1050},timezoneId:'Asia/Kolkata'}),page=await context.newPage();page.on('pageerror',err=>report.errors.push(err.message));await page.goto(base+'/studio/login');await page.getByLabel('Email address').fill(e['CURE_'+role+'_EMAIL']);await page.getByLabel('Password',{exact:true}).fill(e['CURE_'+role+'_PASSWORD']);await page.getByRole('button',{name:'Enter workspace',exact:true}).click();await page.getByRole('heading',{name:'Make time count.'}).waitFor();await ready(page);return {page,context};}
async function visit(page,screen,id){const begin=performance.now();await page.goto(base+'/studio/'+screen+(id?'?case='+id:''));await ready(page);report.timings.push({screen,ms:Math.round(performance.now()-begin)});}
function check(name,value){assert.ok(value,name);report.checks.push(name);console.log('PASS '+name);}
try{
 const anonymous=await browser.newContext(),anon=await anonymous.newPage();await anon.goto(base+'/studio/finance');check('protected route redirects unauthenticated user',new URL(anon.url()).pathname==='/studio/login');
 const noCookie=await anon.request.post(base+'/api/studio',{headers:{origin:base},data:{resource:'overview'}});check('protected cookie API rejects missing session',noCookie.status()===401);
 const csrf=await anon.request.post(base+'/api/session',{headers:{origin:'https://untrusted.example'},data:{action:'current'}});check('cross-origin session mutation rejected',csrf.status()===403);await anonymous.close();
 const manager=await signIn('MANAGER'),m=manager.page;check('manager established genuine authenticated session',true);
 await visit(m,'cases');await m.getByRole('button',{name:'New notice',exact:true}).click();await m.getByLabel('Unique source reference').fill('frontend-e2e-'+randomUUID());const time=await m.evaluate(()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19);});await m.getByLabel('Actual notice time (local timezone)').fill(time);
 const malicious='Synthetic rectification notice. <img src=x onerror="window.__injected=true">';await m.getByLabel('Notice text',{exact:true}).fill(malicious);await m.getByRole('button',{name:'Confirm intake',exact:true}).click();await m.waitForURL(/\/studio\/case\?case=/);await ready(m);const id=new URL(m.url()).searchParams.get('case');report.caseId=id;check('new notice persisted through UI',Boolean(id));
 await m.getByRole('button',{name:'Confirm rule',exact:true}).click();await m.getByLabel('Contract rule',{exact:true}).selectOption(e.CURE_TEST_SHORT_RULE);await m.getByRole('button',{name:'Confirm confirm',exact:true}).click();await m.getByRole('dialog').waitFor({state:'hidden'});await ready(m);
 const supervisor=await signIn('SUPERVISOR'),s=supervisor.page;await visit(s,'supervisor',id);await s.getByLabel('What was completed?').fill('Synthetic cleaning completed and room inspected.');await s.getByRole('button',{name:'Submit evidence',exact:true}).click();await s.getByRole('status').filter({hasText:'Evidence persisted'}).waitFor();check('supervisor evidence saved through protected form',true);
 // Worker runs with provider billing explicitly disabled; no provider credentials inherited.
 const deadline=Date.now()+90000;
 let processed=false,lastState='unavailable';
 while(Date.now()<deadline){
  const wr=spawnSync(process.execPath,['src/worker.ts','--once'],{cwd:e.CURE_WORKER_ROOT??process.cwd(),env:{PATH:e.PATH,HOME:e.HOME,SUPABASE_URL:e.SUPABASE_URL,SUPABASE_ANON_KEY:e.SUPABASE_ANON_KEY,SUPABASE_SERVICE_ROLE_KEY:e.SUPABASE_SERVICE_ROLE_KEY,MODEL_ENABLED:'false'},encoding:'utf8',timeout:12000});
  assert.equal(wr.status,0,'worker iteration failed: '+(wr.stderr||'no diagnostic').slice(0,300));
  const res=await m.request.post(base+'/api/studio',{headers:{origin:base},data:{resource:'command',command:{action:'diagnostics',caseId:id}}});
  if(!res.ok())throw Error('case diagnostics failed: HTTP '+res.status());
  const diagnostic=(await res.json()).result;
  const item=diagnostic.evidence?.find(x=>x.raw==='Synthetic cleaning completed and room inspected.');
  const job=diagnostic.jobs?.find(x=>x.evidence===item?.id);
  lastState=JSON.stringify({evidence:item?.state??'missing',job:job?.state??'missing',attempts:job?.attempts??null});
  if(item?.state==='processed'&&job?.state==='done'){processed=true;break;}
  if(job?.state==='dead')throw Error('case evidence job failed: '+lastState);
  await new Promise(r=>setTimeout(r,500));
 }
 if(!processed)throw Error('case evidence job stalled after 90 seconds: '+lastState);
 await visit(m,'case',id);await m.getByRole('button',{name:'Verify',exact:true}).first().click();await m.getByLabel('Exact verified excerpt').fill('Synthetic cleaning completed and room inspected.');await m.getByRole('button',{name:'Confirm verify',exact:true}).click();await m.getByRole('dialog').waitFor({state:'hidden'});await ready(m);check('manager verified exact processed evidence',true);
 await visit(m,'communications',id);check('untrusted notice renders as text',await m.getByText(malicious,{exact:true}).count()===1);check('malicious markup never executes',await m.evaluate(()=>!window.__injected&&document.querySelector('.source img')===null));
 const d=await m.request.post(base+'/api/studio',{headers:{origin:base},data:{resource:'command',command:{action:'read',caseId:id}}});const current=(await d.json()).result;
 // Wait for the actual one-minute contractual cutoff; never alter timestamps.
 while(Date.now()<new Date(current.cutoff).getTime()+500){await new Promise(r=>setTimeout(r,Math.min(10000,new Date(current.cutoff).getTime()+500-Date.now())));}
 await visit(m,'case',id);await m.getByRole('button',{name:'Publish for review',exact:true}).click();await m.getByRole('button',{name:'Confirm publish',exact:true}).click();await m.getByRole('dialog').waitFor({state:'hidden'});await ready(m);check('publication used real elapsed contractual cutoff',true);
 const customer=await signIn('CUSTOMER'),c=customer.page;await visit(c,'customer',id);await c.getByRole('button',{name:'Accept proposal',exact:true}).click();await c.getByRole('button',{name:'Confirm accept',exact:true}).click();await c.getByRole('dialog').waitFor({state:'hidden'});await ready(c);check('independent customer accepted exact revision through UI',true);
 const finance=await signIn('FINANCE'),f=finance.page;await visit(f,'finance',id);check('finance sees persisted zero-credit receipt',await f.locator('.receipt .metric').innerText()==='£0.00');await f.screenshot({path:screenshots+'/finance-journey.png',fullPage:true});
 const other=await signIn('CUSTOMER_B');const denied=await other.page.request.post(base+'/api/studio',{headers:{origin:base},data:{resource:'command',command:{action:'read',caseId:id}}});check('cross-account case read denied through actual application',denied.status()===403);
 const forbidden=await s.request.post(base+'/api/studio',{headers:{origin:base},data:{resource:'communications',caseId:id}});check('supervisor cannot read raw communications',forbidden.status()===403);
 await visit(s,'ai',id);check('unauthorized workspace shows denied state',await s.getByText('This workspace is not available for the selected account and role.').count()===1);
 const expired=await browser.newContext();await expired.addCookies([{name:'cw_access',value:'expired.invalid.jwt',url:base,httpOnly:true,sameSite:'Strict'}]);const ep=await expired.newPage();await ep.goto(base+'/studio/cases');check('invalid session token cannot open protected route',new URL(ep.url()).pathname==='/studio/login');await expired.close();
 // Render all fourteen screens across four target viewport classes using permitted sessions.
 const all=[['login',m],['overview',m],['cases',m],['case',m],['ai',m],['communications',m],['contracts',m],['supervisor',s],['customer',c],['finance',f],['integrations',m],['reliability',m],['security',m],['settings',m]];
 for(const [width,height,label] of [[1440,1050,'desktop'],[1280,800,'laptop'],[768,1024,'tablet'],[390,844,'mobile']]){
  for(const [screen,p] of all){await p.setViewportSize({width,height});if(screen==='login')await p.goto(base+'/studio/login');else await visit(p,screen,id);await p.screenshot({path:screenshots+'/'+screen+'-'+label+'.png',fullPage:true});const overflow=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);report.screens.push({screen,viewport:label,overflow});assert.equal(overflow,false,screen+' '+label+' overflow');}
 }
 await visit(m,'settings',id);await m.getByRole('button',{name:'Toggle Motion effects'}).click();check('motion preference responds to keyboard-accessible control',await m.getByRole('button',{name:'Toggle Motion effects'}).getAttribute('aria-pressed')==='false');
 await m.getByRole('button',{name:'Search workspaces',exact:true}).click();await m.getByLabel('Search screens',{exact:true}).fill('contracts');await m.getByRole('dialog').getByRole('button',{name:'Contracts',exact:true}).click();await m.waitForURL(/\/studio\/contracts/);check('workspace search navigates',new URL(m.url()).pathname==='/studio/contracts');
 check('no browser runtime errors',report.errors.length===0);
 await writeFile(screenshots+'/frontend-browser-report.json',JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify({checks:report.checks.length,screens:report.screens.length,errors:report.errors.length,caseId:id}));
}finally{await browser.close();}
