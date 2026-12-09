import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceBalance,publicResource,validateResource,canManageResources} from './resources.mjs';
import {makeSimpleEntry} from './simple-entry.mjs';
import {validateEntry,cashTotals} from './domain.mjs';
const user={role:'supervisor',name:'Supervisor'},date='2026-11-16';
const directory=[{id:'person-1',name:'Test person',type:'staff'},{id:'machine-1',name:'JCB',type:'equipment'}];
test('charges and advances reconcile without counting expenses twice',()=>{
 const entry=(kind,amount,extra={},status='approved')=>({kind,status,data:{resourceId:'person-1',amount,direction:'Paid out',...extra}});
 const entries=[entry('resource_charge',5000),entry('payment',1000,{purpose:'Labour payment'}),entry('payment',500,{purpose:'Staff advance'}),entry('payment',9000,{},'void'),entry('payment',200,{},'submitted')];
 assert.deepEqual(resourceBalance('person-1',entries),{charges:5000,paid:1500,advances:500,due:3500,credit:0,pending:1});
 assert.equal(cashTotals(entries).paid,1500);
 entries.push(entry('payment',4000,{purpose:'Staff advance'}));assert.equal(resourceBalance('person-1',entries).credit,500);
 assert.equal(resourceBalance('other',entries).paid,0);
});
test('supervisor and viewer directory excludes rates and personal finance',()=>{
 const row={id:'person-1',type:'staff',details:{rate:900,phone:'123',party:'Supplier',notes:'Private',occupation:'Driver',ownership:'Owned'}};
 for(const role of ['supervisor','viewer']){assert.equal(canManageResources({role}),false);assert.deepEqual(publicResource(row,{role}).details,{occupation:'Driver',ownership:'Owned'});}
 assert.equal(publicResource(row,{role:'office'}).details.rate,900);
 assert.equal(validateResource({type:'staff',name:' Person ',details:{rate:''}}).details.rate,null);
 assert.throws(()=>validateResource({type:'staff',name:'Person',details:{rate:-1}}));
});
test('all five minimal field forms validate without inventing costs',()=>{
 const cases={progress:{side:'RHS',stage:'Raft',quantity:'12',segment:'440–452'},material:{quantity:'27',material:'Cement',movement:'Consumption',location:'RHS site'},labour:{resourceId:'person-1',attendance:'Half day',task:''},equipment:{resourceId:'machine-1',reportedHours:'8',diesel:'20',operator:'',breakdown:'None'},plan:{task:'Wall lift',materials:'Cement 30 bags',labour:'12',machines:''}};
 for(const [kind,values] of Object.entries(cases)){const row=validateEntry(makeSimpleEntry(kind,{...values,date},user,directory));assert.equal(row.data.entryMode,'Simple');if(kind==='labour'){assert.equal(row.data.rate,'');assert.equal(row.data.hours,4);assert.equal(row.data.crew,'Test person');}if(kind==='equipment'){assert.equal(row.data.charge,'');assert.equal(row.data.opening,'');assert.equal(row.data.reportedHours,8);assert.equal(row.data.reason,'None');}}
 const absent=validateEntry(makeSimpleEntry('labour',{date,resourceId:'person-1',attendance:'Absent'},user,directory));assert.equal(absent.data.hours,0);
 const old={data:{basis:'Cumulative total',quantity:440}};
 assert.equal(makeSimpleEntry('progress',{date,quantity:452},user,directory,old).data.basis,'Cumulative total');
});
