import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {reportingPeople,changeStatements} from './entry-changes.mjs';
import {canChangeEntry,visibleHistory,canReview} from './permissions.mjs';
import {cashTotals,stockLedger} from './domain.mjs';
const office={role:'office',email:'office@example.test'};
test('reporting choices never determine account permissions',()=>{
 assert.deepEqual(reportingPeople,['Supervisor','Owner','Office']);
 assert.equal(canReview({...office,reporter:'Owner'}),false);
});
test('all three roles can change permitted records; staff cannot change others or income',()=>{
 for(const role of ['owner','supervisor','office']){
  const user={...office,role};const entry={status:'approved',kind:'material',createdBy:office.email};
  assert.equal(canChangeEntry(user,entry),true);
  assert.equal(canChangeEntry(user,{...entry,createdBy:'other@example.test'}),role==='owner');
  assert.equal(canChangeEntry(user,{...entry,status:'void'}),false);
 }
 assert.equal(canChangeEntry(office,{status:'approved',kind:'payment',data:{direction:'Received'},createdBy:office.email}),false);
});
test('history cannot reveal previously restricted income to a demoted staff account',()=>{
 const before={created_by:office.email,kind:'payment',data:JSON.stringify({direction:'Received',amount:1234})};
 const after={...before,data:JSON.stringify({direction:'Paid out',amount:40})};
 const event={detail:JSON.stringify({before,after})};
 assert.deepEqual(visibleHistory(office,[event]),[]);
 assert.equal(visibleHistory({...office,role:'owner'},[event]).length,1);
});
test('edits and deletions preserve snapshots atomically and reject stale writes',()=>{
 const before={id:'entry1',kind:'payment',date:'2026-11-14',reporter:'Office',data:JSON.stringify({direction:'Paid out',amount:500}),notes:'original',status:'approved',review_note:'ok',reviewed_by:'owner@example.test',reviewed_at:'2026-11-14T06:00:00Z',created_by:office.email,created_at:'2026-11-14T05:00:00Z',attachment:'{"id":"evidence"}'};
 const edited={...before,notes:'corrected',data:JSON.stringify({direction:'Paid out',amount:400}),status:'submitted',review_note:null,reviewed_by:null,reviewed_at:null};
 const removed={...edited,status:'void',review_note:'duplicate',reviewed_by:office.email,reviewed_at:'2026-11-14T08:00:00Z'};
 const event={id:'edit1',actor:office.email,action:'edited',at:'2026-11-14T07:00:00Z',reason:'wrong amount'};
 const data={before,edited,removed,edit:changeStatements(before,edited,event,'initial'),stale:changeStatements(before,{...before,notes:'stale'},{...event,id:'stale'},'initial'),remove:changeStatements(edited,removed,{...event,id:'remove1',action:'deleted (retained)',reason:'duplicate'},'edit1'),again:changeStatements(removed,edited,{...event,id:'restore'},'remove1')};
 const script=`import sqlite3,json,sys
d=json.load(sys.stdin); c=sqlite3.connect(':memory:')
c.execute('CREATE TABLE entries (id TEXT PRIMARY KEY,work_id TEXT DEFAULT "dru-cmgr",kind TEXT,date TEXT,reporter TEXT,data TEXT,notes TEXT,status TEXT,review_note TEXT,reviewed_by TEXT,reviewed_at TEXT,created_by TEXT,created_at TEXT,attachment TEXT)')
c.execute('CREATE TABLE audit (id TEXT PRIMARY KEY,work_id TEXT DEFAULT "dru-cmgr",entry_id TEXT,actor TEXT,action TEXT,at TEXT,detail TEXT)')
row=d['before'];c.execute('INSERT INTO entries ('+','.join(row)+') VALUES ('+','.join('?' for _ in row)+')',list(row.values()))
c.execute("INSERT INTO audit (id,entry_id,actor,action,at,detail) VALUES ('initial','entry1','owner','approved','date','original')");c.commit()
def run(statements):
 with c:
  for s in statements:c.execute(s['sql'],s['values'])
run(d['edit']);run(d['stale'])
assert c.execute('SELECT notes,status,attachment FROM entries').fetchone()==('corrected','submitted','{"id":"evidence"}')
assert c.execute('SELECT COUNT(*) FROM audit').fetchone()[0]==2
run(d['remove']);run(d['again'])
assert c.execute('SELECT COUNT(*) FROM entries').fetchone()[0]==1
assert c.execute('SELECT status FROM entries').fetchone()[0]=='void'
assert c.execute('SELECT COUNT(*) FROM audit').fetchone()[0]==3
saved=json.loads(c.execute("SELECT detail FROM audit WHERE id='remove1'").fetchone()[0])
assert saved['before']==d['edited'] and saved['after']==d['removed']
assert saved['reason']=='duplicate'
print('ok')`;
 const r=spawnSync('python',['-c',script],{input:JSON.stringify(data),encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/ok/);
});
test('deleted records remain readable but do not affect totals',()=>{
 assert.equal(cashTotals([{kind:'payment',status:'void',data:{direction:'Paid out',amount:700}}]).paid,0);
 assert.deepEqual(stockLedger([{kind:'material',status:'void',data:{material:'Cement',movement:'Receipt',quantity:20,unit:'bags',location:'Camp'}}]),[]);
});
