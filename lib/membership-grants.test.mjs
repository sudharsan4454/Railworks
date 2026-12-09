import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
import {membershipGrants,membershipStatements} from './membership-grants.mjs';import {canCreateEntry,canReadEntry,canReview} from './permissions.mjs';
test('requested account gets entry-only office permissions',()=>{const grant=membershipGrants.find(g=>g.email==='gsrconstructionsgtl@gmail.com');assert.equal(grant.email,'gsrconstructionsgtl@gmail.com');assert.equal(grant.role,'office');assert.ok(canCreateEntry(grant,{kind:'invoice'}));assert.ok(canCreateEntry(grant,{kind:'payment',data:{direction:'Paid out'}}));assert.equal(canCreateEntry(grant,{kind:'payment',data:{direction:'Received'}}),false);assert.equal(canReadEntry(grant,{kind:'billing',createdBy:grant.email}),false);assert.equal(canReview(grant),false);});
test('provisioning is atomic, audited once and does not undo later role changes',()=>{const statements=membershipStatements(membershipGrants[0],'owner@example.test','2026-11-14T09:00:00Z');const script=`import sys,json,sqlite3
s=json.load(sys.stdin);db=sqlite3.connect(':memory:')
db.executescript('CREATE TABLE members(email TEXT PRIMARY KEY,name TEXT,role TEXT); CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT); CREATE TABLE audit(id TEXT PRIMARY KEY,actor TEXT,action TEXT,at TEXT,detail TEXT);')
def apply():
 with db:
  for x in s: db.execute(x['sql'],x['values'])
apply()
assert db.execute('SELECT role FROM members').fetchone()[0]=='office'
assert db.execute('SELECT COUNT(*) FROM audit').fetchone()[0]==1
db.execute("UPDATE members SET role='viewer'");db.commit()
apply()
assert db.execute('SELECT role FROM members').fetchone()[0]=='viewer'
assert db.execute('SELECT COUNT(*) FROM audit').fetchone()[0]==1
print('ok')
`;const r=spawnSync('python3',['-c',script],{input:JSON.stringify(statements),encoding:'utf8'});assert.equal(r.status,0,r.stderr);});

test('GSR latest grant has full owner access and preserves Ravi view-only access',()=>{
 const grants=membershipGrants.filter(g=>g.email==='gsrconstructionsgtl@gmail.com');
 assert.equal(grants[0].role,'office');const latest=grants.at(-1);assert.equal(latest.role,'owner');
 assert.ok(canCreateEntry(latest,{kind:'billing'}));assert.ok(canReadEntry(latest,{kind:'billing',createdBy:'someone@example.test'}));assert.ok(canReview(latest));
 assert.equal(membershipGrants.find(g=>g.email==='ravikiran.j12345@gmail.com').role,'viewer');
});
test('owner promotion is applied once and later role changes remain authoritative',()=>{
 const statements=membershipGrants.filter(g=>g.email==='gsrconstructionsgtl@gmail.com').map(g=>membershipStatements(g,'owner@example.test','2026-11-16T06:00:00Z'));
 const script=`import sys,json,sqlite3
s=json.load(sys.stdin);db=sqlite3.connect(':memory:')
db.executescript('CREATE TABLE members(email TEXT PRIMARY KEY,name TEXT,role TEXT); CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT); CREATE TABLE audit(id TEXT PRIMARY KEY,actor TEXT,action TEXT,at TEXT,detail TEXT);')
def apply(statements):
 with db:
  for x in statements:db.execute(x['sql'],x['values'])
apply(s[0])
assert db.execute('SELECT role FROM members').fetchone()[0]=='office'
for group in s:apply(group)
assert db.execute('SELECT role FROM members').fetchone()[0]=='owner'
assert db.execute('SELECT COUNT(*) FROM audit').fetchone()[0]==2
db.execute("UPDATE members SET role='supervisor'");db.commit()
for group in s:apply(group)
assert db.execute('SELECT role FROM members').fetchone()[0]=='supervisor'
assert db.execute('SELECT COUNT(*) FROM audit').fetchone()[0]==2
`;
 const r=spawnSync('python3',['-c',script],{input:JSON.stringify(statements),encoding:'utf8'});assert.equal(r.status,0,r.stderr);
});
