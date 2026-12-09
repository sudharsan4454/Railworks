import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';
import * as permissions from './permissions.mjs';
import * as team from './team-roles.mjs';
import * as changes from './entry-changes.mjs';
import * as domain from './domain.mjs';
import * as works from './works.mjs';
import * as resources from './resources.mjs';

// Execute the actual API handlers against SQLite with D1-shaped bindings.
test('multi-work migration, API isolation, persistent works and retained deletion history',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'sid-works-')),dbfile=join(dir,'test.sqlite');
 const py=`import json,sys,sqlite3
x=json.load(sys.stdin);c=sqlite3.connect(sys.argv[1]);c.row_factory=sqlite3.Row
if 'script' in x:c.executescript(x['script']);c.commit();print('null');sys.exit()
out=[]
with c:
 for q in x['queries']:
  cur=c.execute(q['sql'],q.get('values',[])); rows=[dict(r) for r in cur.fetchall()] if cur.description else []
  out.append({'results':rows,'meta':{'changes':max(0,cur.rowcount)}})
print(json.dumps(out))`;
 function sql(input){const r=spawnSync('python3',['-c',py,dbfile],{input:JSON.stringify(input),encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
 function prepare(query){return {sql:query,values:[],bind(...values){this.values=values;return this;},async all(){return sql({queries:[this]})[0];},async first(){return (await this.all()).results[0]??null;},async run(){return this.all();}};}
 const db={prepare,async batch(queries){return sql({queries});}};
 let user={email:'owner@example.test',displayName:'Owner',role:'owner'};
 const privateProject={facts:[['Raft','1.70 m wide']]};
 const injected={
 'cloudflare:workers':{env:{DB:db}},
 '../../../lib/access':{access:async()=>user,checkOrigin:()=>{},fail:e=>Response.json({error:e.message},{status:e.message==='FORBIDDEN'?403:400})},
 '../../../lib/permissions.mjs':permissions,'../../../lib/team-roles.mjs':team,'../../../lib/entry-changes.mjs':changes,'../../../lib/domain.mjs':domain,'../../../lib/works.mjs':works,
 '../../../lib/project-private':{privateProject,ownerEmail:user.email},'../../../lib/resources.mjs':resources
 };
 function moduleFrom(path,imports){const exports={};const js=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('exports','require',js)(exports,name=>{assert.ok(name in imports,'Unexpected dependency '+name);return imports[name];});return exports;}
 try{
 sql({script:readFileSync('drizzle/0000_amusing_kate_bishop.sql','utf8')});
 sql({queries:[{sql:"INSERT INTO entries (id,kind,date,reporter,data,notes,status,created_by,created_at) VALUES ('legacy','progress','2026-11-14','Supervisor','{}','','approved','owner@example.test','2026-11-14')"}]});
 sql({script:readFileSync('drizzle/0001_chilly_mole_man.sql','utf8')});
 sql({script:readFileSync('drizzle/0002_dusty_reaper.sql','utf8')});
 injected['../../../lib/work-access']=moduleFrom('lib/work-access.ts',{'cloudflare:workers':{env:{DB:db}},'./project-private':{ownerEmail:user.email},'./works.mjs':works});
 const api=moduleFrom('app/api/data/route.ts',injected);
 const req=(id=works.defaultWorkId)=>new Request('https://example.test/api/data?work='+id);
 const post=(work,body)=>api.POST(new Request(req(work),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
 let result=await (await api.GET(req())).json();assert.equal(result.entries[0].id,'legacy');assert.equal(result.entries[0].workId,works.defaultWorkId);assert.equal(result.works.length,1);
 const second=crypto.randomUUID();let response=await post(works.defaultWorkId,{action:'create-work',id:second,name:'Future road',description:'Road work',location:'Site B'});assert.equal(response.status,200,await response.text());
 result=await (await api.GET(req(second))).json();assert.equal(result.entries.length,0);assert.equal(result.works.length,2);assert.deepEqual(result.project.facts,[]);
 const payment=(id,amount)=>({action:'create',id,kind:'payment',date:'2026-11-14',reporter:'Office',data:{direction:'Paid out',party:'Vendor',amount,purpose:'Other',reference:'SAME-REF',invoice:'',method:'Cash'}});
 const firstPayment=crypto.randomUUID(),secondPayment=crypto.randomUUID();
 for(const [work,id,amount] of [[works.defaultWorkId,firstPayment,100],[second,secondPayment,700]]){
 response=await post(work,payment(id,amount));assert.equal(response.status,200,await response.text());
 result=await (await api.GET(req(work))).json();const record=result.entries.find(e=>e.id===id);
 response=await post(work,{action:'review',id,status:'approved',version:record.version});assert.equal(response.status,200,await response.text());
 }
 let first=await (await api.GET(req())).json(),other=await (await api.GET(req(second))).json();
 assert.equal(domain.cashTotals(first.entries).paid,100);assert.equal(domain.cashTotals(other.entries).paid,700);
 assert.equal(other.entries.length,1);assert.ok(other.audit.every(a=>a.work_id===second));
 response=await post(second,{action:'remove',id:firstPayment,version:first.entries.find(e=>e.id===firstPayment).version,reason:'Wrong work'});assert.equal(response.status,403);
 const row=other.entries[0];response=await post(second,{action:'remove',id:row.id,version:row.version,reason:'Duplicate'});assert.equal(response.status,200,await response.text());
 other=await (await api.GET(req(second))).json();assert.equal(other.entries[0].status,'void');assert.equal(other.entries[0].history[0].action,'deleted (retained)');assert.equal(domain.cashTotals(other.entries).paid,0);
 user={email:'office@example.test',displayName:'Office',role:'office'};
 response=await post(second,{action:'create-work',id:crypto.randomUUID(),name:'Unauthorized'});assert.equal(response.status,403);
 result=await (await api.GET(req(second))).json();assert.deepEqual(result.entries,[]);assert.equal(result.works.length,2);assert.equal(result.project,null);
 user={email:'ravikiran.j12345@gmail.com',displayName:'Ravi',role:'viewer'};
 result=await (await api.GET(req())).json();assert.equal(result.entries.length,1);assert.equal(result.entries[0].id,'legacy');assert.equal(result.project,null);assert.deepEqual(result.audit,[]);
 response=await post(works.defaultWorkId,{action:'remove',id:'legacy',reason:'Viewer attempt'});assert.equal(response.status,403);
 response=await post(works.defaultWorkId,{action:'member',email:'new@example.test',name:'New',role:'owner'});assert.equal(response.status,403);
 response=await post(works.defaultWorkId,payment(crypto.randomUUID(),30));assert.equal(response.status,403);
 response=await post(works.defaultWorkId,{action:'review',id:'legacy',status:'approved'});assert.equal(response.status,403);
 response=await post(works.defaultWorkId,{action:'create-work',id:crypto.randomUUID(),name:'Denied'});assert.equal(response.status,403);
 response=await api.GET(req('nonexistent'));assert.equal(response.status,400);
 const resourceApi=moduleFrom('app/api/resources/route.ts',injected);
 const resourcePost=(work,body)=>resourceApi.POST(new Request(req(work),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
 const staffId=crypto.randomUUID(),staff={action:'save',id:staffId,type:'staff',name:'Test supervisor',details:{rate:1000,basis:'day'}};
 for(const role of ['viewer','supervisor']){user={email:role+'@example.test',displayName:role,role};response=await resourcePost(works.defaultWorkId,staff);assert.equal(response.status,403);}
 user={email:'office@example.test',displayName:'Office',role:'office'};
 response=await resourcePost(works.defaultWorkId,staff);assert.equal(response.status,200,await response.text());
 let register=await (await resourceApi.GET(req())).json();assert.equal(register.resources.length,9);assert.equal(register.resources.find(r=>r.id===staffId).details.rate,1000);
 assert.equal((await (await resourceApi.GET(req(second))).json()).resources.length,0);
 const advance={...payment(crypto.randomUUID(),500),data:{...payment('',500).data,resourceId:staffId,purpose:'Staff advance',reference:'ADV-1'}};
 response=await post(second,advance);assert.equal(response.status,400);
 response=await post(works.defaultWorkId,advance);assert.equal(response.status,200,await response.text());
 const charge={action:'create',id:crypto.randomUUID(),kind:'resource_charge',date:'2026-11-14',reporter:'Office',data:{resourceId:staffId,party:'Name override',period:'Opening dues',amount:2000}};
 response=await post(works.defaultWorkId,charge);assert.equal(response.status,200,await response.text());
 user={email:'owner@example.test',displayName:'Owner',role:'owner'};
 let data=await (await api.GET(req())).json();
 for(const id of [advance.id,charge.id]){const record=data.entries.find(r=>r.id===id);assert.equal(record.data.party,'Test supervisor');response=await post(works.defaultWorkId,{action:'review',id,status:'approved',version:record.version});assert.equal(response.status,200,await response.text());}
 register=await (await resourceApi.GET(req())).json();assert.equal(resources.resourceBalance(staffId,register.entries).due,1500);
 user={email:'other-office@example.test',displayName:'Office 2',role:'office'};
 data=await (await api.GET(req())).json();assert.ok(data.entries.some(e=>e.id===charge.id));assert.ok(data.entries.some(e=>e.id===advance.id));assert.ok(!data.entries.some(e=>e.id===firstPayment));
 register=await (await resourceApi.GET(req())).json();const person=register.resources.find(r=>r.id===staffId);
 response=await resourcePost(second,{action:'archive',id:staffId,version:person.updated_at,reason:'Wrong work'});assert.equal(response.status,400);
 response=await resourcePost(works.defaultWorkId,{action:'archive',id:staffId,version:person.updated_at,reason:'Finished work'});assert.equal(response.status,200,await response.text());
 register=await (await resourceApi.GET(req())).json();assert.equal(register.resources.find(r=>r.id===staffId).status,'archived');assert.equal(resources.resourceBalance(staffId,register.entries).due,1500);assert.ok(register.history.some(h=>h.action==='resource archived'));
 response=await post(works.defaultWorkId,{...advance,id:crypto.randomUUID()});assert.equal(response.status,400);
 user={email:'supervisor@example.test',displayName:'Supervisor',role:'supervisor'};
 register=await (await resourceApi.GET(req())).json();assert.deepEqual(register.entries,[]);assert.deepEqual(register.history,[]);assert.equal(register.resources.find(r=>r.id===staffId).details.rate,undefined);

 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('work names and request selection are validated',()=>{
 assert.throws(()=>works.validateWork({name:' '}));assert.throws(()=>works.validateWork({name:'A'.repeat(101)}));
 assert.equal(works.validateWork({name:' Future work '}).name,'Future work');
 assert.equal(works.workIdFromRequest(new Request('https://example.test/api/data')),works.defaultWorkId);
 assert.equal(works.workIdFromRequest(new Request('https://example.test/api/data?work=next')),'next');
});
