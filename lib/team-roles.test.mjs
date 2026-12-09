import test from 'node:test';
import assert from 'node:assert/strict';
import {entryRoles, resolveRole, canAssignRole, teamMembers} from './team-roles.mjs';
import {canCreateEntry,canReview} from './permissions.mjs';
const primary='primary@example.test', member='member@example.test';
test('all three assignable roles can submit progress; only owners approve',()=>{
  assert.deepEqual(entryRoles,['owner','supervisor','office']);
  for(const role of entryRoles){
    assert.equal(resolveRole(member,primary,role),role);
    assert.equal(canCreateEntry({role},{kind:'progress'}),true);
    assert.equal(canReview({role}),role==='owner');
  }
});
test('only owners can assign roles, including additional owners',()=>{
  for(const role of entryRoles)assert.ok(canAssignRole('owner',member,role,primary));
  for(const actor of ['office','supervisor','viewer',undefined])
    for(const role of entryRoles)assert.equal(canAssignRole(actor,member,role,primary),false);
  assert.equal(canAssignRole('owner',member,'administrator',primary),false);
});
test('primary owner cannot be demoted and unknown members remain denied',()=>{
  assert.equal(canAssignRole('owner',primary,'office',primary),false);
  assert.equal(resolveRole(primary,primary,'office'),'owner');
  assert.equal(resolveRole(member,primary,undefined),null);
  assert.equal(resolveRole(member,primary,'administrator'),null);
});
test('people list includes primary owner exactly once',()=>{
  const team=teamMembers([{email:primary,name:'Old',role:'office'},{email:member,name:'Office',role:'office'}],primary);
  assert.equal(team.length,2);assert.equal(team[0].role,'owner');assert.equal(team[1].email,member);
});
