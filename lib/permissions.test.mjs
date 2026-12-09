import test from 'node:test';import assert from 'node:assert/strict';
import {canCreateEntry,canReview,canReadEntry,canReadFile,scopedPayload,allowedKinds} from './permissions.mjs';
const owner={role:'owner',email:'owner@example.test',displayName:'Owner'},office={role:'office',email:'office@example.test',displayName:'Office'},supervisor={role:'supervisor',email:'site@example.test',displayName:'Supervisor'};
const entry=(kind,data={},createdBy=office.email)=>({id:'e',kind,data,createdBy});
test('owner retains all finance and verification permissions',()=>{assert.ok(canCreateEntry(owner,entry('payment',{direction:'Received'})));assert.ok(canReadEntry(owner,entry('billing')));assert.ok(canReview(owner));});
test('staff cannot create receipts, billing or approve/void records',()=>{for(const u of [office,supervisor,{role:'viewer',email:'v@test'}]){assert.equal(canCreateEntry(u,entry('payment',{direction:'Received'})),false);assert.equal(canCreateEntry(u,entry('billing')),false);assert.equal(canReview(u),false);}});
test('office can enter invoices and outgoing payments; supervisors keep field entries',()=>{assert.ok(canCreateEntry(office,entry('invoice')));assert.ok(canCreateEntry(office,entry('payment',{direction:'Paid out'})));assert.ok(canCreateEntry(supervisor,entry('material')));assert.equal(canCreateEntry(supervisor,entry('invoice')),false);assert.equal(canCreateEntry(supervisor,entry('payment',{direction:'Paid out'})),false);});
test('even previously self-created receipts and billing are hidden from office',()=>{assert.equal(canReadEntry(office,entry('payment',{direction:'Received'})),false);assert.equal(canReadEntry(office,entry('billing')),false);assert.ok(canReadEntry(office,entry('payment',{direction:'Paid out'})));});
test('staff reads are restricted to own permitted records',()=>{assert.equal(canReadEntry(office,entry('invoice',{},owner.email)),false);assert.equal(canReadEntry(supervisor,entry('material',{},office.email)),false);assert.ok(canReadEntry(supervisor,entry('material',{},supervisor.email)));});
test('staff response excludes contract amounts, receipts, members and audit',()=>{const payload=scopedPayload(office,[entry('payment',{direction:'Received',amount:900000}),entry('invoice',{amount:300})],[{email:'secret-member'}],[{detail:'900000 received'}],{contractValue:43297440.23,commission:'3%'});assert.equal(payload.project,null);assert.deepEqual(payload.members,[]);assert.deepEqual(payload.audit,[]);assert.equal(payload.entries.length,1);assert.equal(JSON.stringify(payload).includes('900000'),false);assert.equal(JSON.stringify(payload).includes('43297440'),false);});
test('attachment links cannot bypass receipt and record permissions',()=>{assert.equal(canReadFile(office,{createdBy:office.email},[entry('payment',{direction:'Received'})]),false);assert.equal(canReadFile(office,{createdBy:owner.email},[entry('invoice',{},owner.email)]),false);assert.ok(canReadFile(office,{createdBy:office.email},[entry('invoice')]));assert.equal(canReadFile(supervisor,{createdBy:office.email},[]),false);assert.ok(canReadFile(owner,{createdBy:office.email},[entry('billing')]));});
test('unknown roles are denied',()=>{const user={role:'administrator',email:office.email};assert.deepEqual(allowedKinds(user.role),[]);assert.equal(canCreateEntry(user,entry('progress')),false);assert.equal(canReadEntry(user,entry('invoice')),false);assert.equal(canReview(user),false);});
test('Ravi viewer can read operational records but has no write or finance permissions',async()=>{
 const {membershipGrants}=await import('./membership-grants.mjs');
 const {canChangeEntry}=await import('./permissions.mjs');
 const {canAssignRole}=await import('./team-roles.mjs');
 const viewer=membershipGrants.find(g=>g.email==='ravikiran.j12345@gmail.com');
 assert.equal(viewer.role,'viewer');
 for(const kind of ['progress','material','labour','equipment','plan']){
  const e={kind,status:'approved',data:{},createdBy:'another@example.test'};
  assert.equal(canReadEntry(viewer,e),true);assert.equal(canCreateEntry(viewer,e),false);assert.equal(canChangeEntry(viewer,e),false);
 }
 for(const kind of ['invoice','payment','billing']){const e={kind,data:{direction:'Paid out'},createdBy:viewer.email};assert.equal(canReadEntry(viewer,e),false);assert.equal(canCreateEntry(viewer,e),false);}
 assert.equal(canReview(viewer),false);assert.equal(canAssignRole(viewer.role,'other@test','owner','owner@test'),false);
 assert.equal(canReadFile(viewer,{createdBy:viewer.email},[]),false);
 const payload=scopedPayload(viewer,[{kind:'progress',createdBy:'other@test'},{kind:'billing',createdBy:'other@test'}],[{email:'private@test'}],[{detail:'private'}],{facts:['private']});
 assert.equal(payload.entries.length,1);assert.equal(payload.project,null);assert.deepEqual(payload.members,[]);assert.deepEqual(payload.audit,[]);
});
