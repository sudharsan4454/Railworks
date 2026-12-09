export const canManageResources=user=>['owner','office'].includes(user.role);
export function validateResource(input){
 const type=input.type,name=String(input.name||'').trim(),details=input.details||{};
 if(!['staff','equipment'].includes(type)||!name||name.length>120)throw Error('Choose staff or equipment and enter a name.');
 const basis=details.basis||'day';if(!['day','month','hour','trip','fixed'].includes(basis))throw Error('Choose a valid rate basis.');
 const rate=details.rate===undefined||details.rate===null||String(details.rate).trim()===''?null:Number(details.rate);
 if(rate!==null&&(!Number.isFinite(rate)||rate<0||rate>1e9))throw Error('Enter a valid agreed rate.');
 const short=(v,max=200)=>String(v||'').trim().slice(0,max);
 const ownership=details.ownership||'Unconfirmed';if(!['Owned','Rented','Unconfirmed'].includes(ownership))throw Error('Choose ownership.');
 return {type,name,details:{occupation:short(details.occupation,80),phone:short(details.phone,30),party:short(details.party,120),basis,rate,ownership,notes:short(details.notes,500)}};
}
export function publicResource(row,user){const details=typeof row.details==='string'?JSON.parse(row.details):row.details;return canManageResources(user)?{...row,details}:{id:row.id,work_id:row.work_id,type:row.type,name:row.name,status:row.status,details:{occupation:details.occupation,ownership:details.ownership}};}
export function resourceBalance(id,entries){
 const approved=entries.filter(e=>e.status==='approved'&&e.data.resourceId===id);
 const charges=approved.filter(e=>e.kind==='resource_charge').reduce((s,e)=>s+Number(e.data.amount),0);
 const payments=approved.filter(e=>e.kind==='payment'&&e.data.direction==='Paid out');
 const paid=payments.reduce((s,e)=>s+Number(e.data.amount),0);
 const advances=payments.filter(e=>['Staff advance','Equipment advance'].includes(e.data.purpose)).reduce((s,e)=>s+Number(e.data.amount),0);
 return {charges,paid,advances,due:Math.max(0,charges-paid),credit:Math.max(0,paid-charges),pending:entries.filter(e=>e.status==='submitted'&&e.data.resourceId===id).length};
}
export const knownEquipment=[['jcb','JCB','Owned'],['hitachi','Hitachi','Rented'],['ajax','Ajax','Rented'],['tractor1','Tractor 1','Rented'],['tractor2','Tractor 2','Unconfirmed'],['tanker1','Water tanker 1','Owned'],['tanker2','Water tanker 2','Owned'],['tipper','Tipper','Unconfirmed']];
export function equipmentSeedStatements(actor,at){const key='resources:initial-dru-equipment-v1';return [...knownEquipment.map(([id,name,ownership])=>({sql:'INSERT OR IGNORE INTO resources (id,work_id,type,name,details,status,created_by,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key=?)',values:['dru-'+id,'dru-cmgr','equipment',name,JSON.stringify({ownership,basis:'day',rate:null,occupation:'',phone:'',party:'',notes:'From project setup; confirm rate and equipment owner.'}),'active',actor,at,at,key]})),{sql:'INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)',values:[key,at]}];}
