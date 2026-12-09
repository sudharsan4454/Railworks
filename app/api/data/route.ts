import {env} from 'cloudflare:workers';
import {access,fail,checkOrigin} from '../../../lib/access';
import {canCreateEntry,canReview,canChangeEntry,visibleHistory,scopedPayload} from '../../../lib/permissions.mjs';
import {privateProject,ownerEmail} from '../../../lib/project-private';
import {canAssignRole,teamMembers} from '../../../lib/team-roles.mjs';
import {reportingPeople,changeStatements} from '../../../lib/entry-changes.mjs';
import {requireWork} from '../../../lib/work-access';
import {defaultWorkId,validateWork,workQueries} from '../../../lib/works.mjs';
import {validateEntry} from '../../../lib/domain.mjs';
export async function GET(request:Request){try{
 const user=await access(),work=await requireWork(request),db=env.DB!;const owner=user.role==='owner';
 const {results}=(owner||user.role==='viewer')?await db.prepare(workQueries.ownerEntries).bind(work.id).all<any>():await db.prepare(user.role==='office'?workQueries.officeEntries:workQueries.staffEntries).bind(work.id,user.email.toLowerCase()).all<any>();
 const records:any[]=results.map(r=>({id:r.id,workId:r.work_id,kind:r.kind,date:r.date,reporter:r.reporter,data:JSON.parse(r.data),notes:r.notes,status:r.status,attachment:r.attachment?JSON.parse(r.attachment):null,createdBy:r.created_by,createdAt:r.created_at,reviewNote:r.review_note,reviewedBy:r.reviewed_by,reviewedAt:r.reviewed_at,replaces:r.replaces}));
 const people=owner?await db.prepare('SELECT * FROM members ORDER BY name').all():{results:[]};
 const history=(owner||user.role==='viewer'||user.role==='office')?await db.prepare('SELECT * FROM audit WHERE work_id=? ORDER BY rowid DESC').bind(work.id).all<any>():await db.prepare('SELECT a.* FROM audit a JOIN entries e ON e.id=a.entry_id WHERE e.work_id=? AND lower(e.created_by)=? ORDER BY a.rowid DESC').bind(work.id,user.email.toLowerCase()).all<any>();
 for(const record of records){const events=history.results.filter((a:any)=>a.entry_id===record.id);record.version=events[0]?.id||null;record.history=visibleHistory(user,events);}
 const works=await db.prepare('SELECT id,name,description,location FROM works ORDER BY created_at,id').all();
 return Response.json({...scopedPayload(user,records,owner?teamMembers(people.results,ownerEmail):[],history.results.slice(0,100),work.id===defaultWorkId?privateProject:{facts:[]}),works:works.results,currentWork:work},{headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
 }catch(e){return fail(e);}}
export async function POST(request:Request){try{checkOrigin(request);const user=await access();if(request.headers.get('content-length')&&Number(request.headers.get('content-length'))>50000)throw Error('Entry too large');const body:any=await request.json();const db=env.DB!,now=new Date().toISOString(),work=await requireWork(request);
 if(body.action==='create-work'){
 if(user.role!=='owner')throw Error('FORBIDDEN');const details=validateWork(body),id=String(body.id||'');if(!/^[0-9a-f-]{36}$/.test(id))throw Error('Invalid work identifier');
 const existing=await db.prepare('SELECT id FROM works WHERE id=?').bind(id).first();if(existing)return Response.json({ok:true,id});
 const duplicate=await db.prepare('SELECT id FROM works WHERE lower(name)=lower(?)').bind(details.name).first();if(duplicate)throw Error('A work with this name already exists. Choose it from the work list.');
 await db.batch([db.prepare('INSERT INTO works (id,name,description,location,created_by,created_at) VALUES (?,?,?,?,?,?)').bind(id,details.name,details.description,details.location,user.email,now),db.prepare('INSERT INTO audit (id,work_id,actor,action,at,detail) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(),id,user.email,'work created',now,details.name)]);return Response.json({ok:true,id});
 }
 if(body.action==='member'){if(user.role!=='owner')throw Error('FORBIDDEN');const email=String(body.email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!canAssignRole(user.role,email,body.role,ownerEmail)||!String(body.name||'').trim())throw Error('Enter a name, valid email and role.');await db.batch([db.prepare('INSERT INTO members (email,name,role) VALUES (?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,role=excluded.role').bind(email,String(body.name).slice(0,120),body.role),db.prepare('INSERT INTO audit (id,work_id,actor,action,at,detail) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(),work.id,user.email,'member updated',now,email+': '+body.role)]);return Response.json({ok:true});}
 if(body.action==='review'){
 if(!canReview(user))throw Error('FORBIDDEN');if(!['approved','rejected'].includes(body.status))throw Error('Invalid review');
 const note=String(body.note||'').trim().slice(0,1500);if(body.status==='rejected'&&!note)throw Error('Explain why this entry needs correction.');
 const row=await db.prepare(workQueries.entry).bind(body.id,work.id).first<any>();if(!row||row.status!=='submitted')throw Error('This entry is no longer pending.');
 const after={...row,status:body.status,review_note:note,reviewed_by:user.email,reviewed_at:now};
 const statements=changeStatements(row,after,{id:crypto.randomUUID(),actor:user.email,action:body.status,at:now,reason:note||'Entry verified'},body.version??null);
 const result=await db.batch(statements.map(s=>db.prepare(s.sql).bind(...s.values)));if(!result[0].meta.changes)throw Error('This record changed since you opened it. Refresh and try again.');return Response.json({ok:true});
 }
 if(['edit','remove','void'].includes(body.action)){
 const row=await db.prepare(workQueries.entry).bind(body.id,work.id).first<any>();
 if(!row||!canChangeEntry(user,{...row,data:JSON.parse(row.data),createdBy:row.created_by}))throw Error('FORBIDDEN');
 const reason=String(body.reason||body.note||'').trim().slice(0,1500);if(!reason)throw Error('Explain this change so it can be tracked.');
 let after={...row};const removing=body.action!=='edit';
 if(removing){after.status='void';after.review_note=reason;after.reviewed_by=user.email;after.reviewed_at=now;}
 else{
 if(!reportingPeople.includes(body.reporter))throw Error('Choose Supervisor, Owner or Office as reporting person.');
 const item:any=validateEntry({...body,kind:row.kind});await validateResourceLink(item,work.id);if(!canCreateEntry(user,item))throw Error('FORBIDDEN');
 if(item.data.reference&&['invoice','payment'].includes(row.kind)){
 const duplicate=await db.prepare(workQueries.duplicate).bind(work.id,row.id,row.kind,item.data.party,item.data.reference).first();if(duplicate)throw Error('This party and reference already exist.');}
 after={...row,date:item.date,reporter:item.reporter,data:JSON.stringify(item.data),notes:item.notes,status:'submitted',review_note:null,reviewed_by:null,reviewed_at:null};
 }
 const statements=changeStatements(row,after,{id:crypto.randomUUID(),actor:user.email,action:removing?'deleted (retained)':'edited',at:now,reason},body.version??null);
 const result=await db.batch(statements.map(s=>db.prepare(s.sql).bind(...s.values)));
 if(!result[0].meta.changes)throw Error('This record changed since you opened it. Refresh and try again.');
 return Response.json({ok:true});
 }
 if(body.action!=='create'||!canCreateEntry(user,body))throw Error('FORBIDDEN');if(!reportingPeople.includes(body.reporter))throw Error('Choose Supervisor, Owner or Office as reporting person.');const item:any=validateEntry(body);await validateResourceLink(item,work.id);const id=String(body.id||'');if(!/^[0-9a-f-]{36}$/.test(id))throw Error('Invalid entry identifier');const existing=await db.prepare('SELECT id,created_by,work_id FROM entries WHERE id=?').bind(id).first<any>();if(existing){if(existing.created_by!==user.email||existing.work_id!==work.id)throw Error('FORBIDDEN');return Response.json({id,ok:true});}
 if(item.data.reference&&['invoice','payment'].includes(item.kind)){const duplicate=await db.prepare(workQueries.duplicate).bind(work.id,id,item.kind,item.data.party,item.data.reference).first();if(duplicate)throw Error('This party and reference already exist. Check the register before submitting again.');}
 let attachment=null;if(body.attachment){const file=await db.prepare(workQueries.attachment).bind(body.attachment.id,user.email,work.id).first<any>();if(!file)throw Error('Attachment not found');attachment=JSON.stringify({id:file.id,name:file.name});}
 await db.batch([db.prepare('INSERT INTO entries (id,work_id,kind,date,reporter,data,notes,status,attachment,created_by,created_at,replaces) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,work.id,item.kind,item.date,item.reporter,JSON.stringify(item.data),item.notes,'submitted',attachment,user.email,now,body.replaces||null),db.prepare('INSERT INTO audit (id,work_id,entry_id,actor,action,at,detail) VALUES (?,?,?,?,?,?,?)').bind(crypto.randomUUID(),work.id,id,user.email,'submitted',now,item.kind)]);return Response.json({id,ok:true});
 }catch(e){return fail(e);}}

async function validateResourceLink(item:any,workId:string){
 const id=item.data.resourceId;
 if(!id){if(item.kind==='resource_charge'||['Staff advance','Equipment advance'].includes(item.data.purpose))throw Error('Choose a name from the staff or equipment list.');return;}
 const resource=await env.DB!.prepare('SELECT id,type,name,status FROM resources WHERE id=? AND work_id=?').bind(id,workId).first<any>();
 if(!resource||resource.status!=='active')throw Error('Choose an active staff member or machine in this work.');
 if(item.kind==='labour'&&resource.type!=='staff'||item.kind==='equipment'&&resource.type!=='equipment')throw Error('Choose the correct staff member or machine.');
 if(item.kind==='labour')item.data.crew=resource.name;
 if(item.kind==='equipment')item.data.machine=resource.name;
 if(['payment','resource_charge'].includes(item.kind)){
 if(Number(item.data.amount)<=0)throw Error('Amount must be more than zero.');
 if(item.kind==='payment'&&item.data.direction!=='Paid out')throw Error('Staff and equipment registers accept outgoing payments only.');
 if(item.data.purpose==='Staff advance'&&resource.type!=='staff'||item.data.purpose==='Equipment advance'&&resource.type!=='equipment')throw Error('Choose the correct advance type.');
 item.data.party=resource.name;
 }
}
