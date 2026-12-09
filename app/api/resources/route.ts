import {env} from 'cloudflare:workers';
import {access,fail,checkOrigin} from '../../../lib/access';
import {requireWork} from '../../../lib/work-access';
import {canManageResources,validateResource,publicResource,equipmentSeedStatements} from '../../../lib/resources.mjs';
import {ownerEmail} from '../../../lib/project-private';
async function seed(workId:string){if(workId!=='dru-cmgr')return;const db=env.DB!;const done=await db.prepare('SELECT value FROM settings WHERE key=?').bind('resources:initial-dru-equipment-v1').first();if(!done)await db.batch(equipmentSeedStatements(ownerEmail,new Date().toISOString()).map(s=>db.prepare(s.sql).bind(...s.values)));}
export async function GET(request:Request){try{const user=await access(),work=await requireWork(request),db=env.DB!;await seed(work.id);
 const {results}=await db.prepare('SELECT * FROM resources WHERE work_id=? ORDER BY type,name').bind(work.id).all<any>();
 const records=canManageResources(user)?await db.prepare("SELECT * FROM entries WHERE work_id=? AND json_extract(data,'$.resourceId') IS NOT NULL AND (kind='resource_charge' OR (kind='payment' AND json_extract(data,'$.direction')='Paid out')) ORDER BY date DESC,created_at DESC").bind(work.id).all<any>():{results:[]};
 const entries=records.results.map((r:any)=>({id:r.id,kind:r.kind,date:r.date,data:JSON.parse(r.data),status:r.status,notes:r.notes,createdBy:r.created_by}));
 const history=canManageResources(user)?await db.prepare("SELECT * FROM audit WHERE work_id=? AND action IN ('resource added','resource updated','resource archived') ORDER BY rowid DESC LIMIT 100").bind(work.id).all():{results:[]};
 return Response.json({resources:results.map(r=>publicResource(r,user)),entries,history:history.results},{headers:{'Cache-Control':'private, no-store'}});
 }catch(e){return fail(e);}}
export async function POST(request:Request){try{checkOrigin(request);const user=await access();if(!canManageResources(user))throw Error('FORBIDDEN');const work=await requireWork(request),db=env.DB!;const body:any=await request.json(),now=new Date().toISOString(),id=String(body.id||'');if(!/^[a-z0-9-]{3,80}$/i.test(id))throw Error('Invalid list entry.');
 const before=await db.prepare('SELECT * FROM resources WHERE id=? AND work_id=?').bind(id,work.id).first<any>();
 if(body.action==='archive'&&!String(body.reason||'').trim())throw Error('Enter a reason for removing this name from the active list.');
 if(!['save','archive'].includes(body.action))throw Error('Unknown action.');if(body.action==='archive'&&!before)throw Error('List entry not found.');
 const item=body.action==='archive'?{type:before.type,name:before.name,details:JSON.parse(before.details)}:validateResource(body);if(before&&item.type!==before.type)throw Error('A staff entry cannot be changed into equipment.');
 if(before&&body.version!==before.updated_at)throw Error('This list entry changed. Refresh and try again.');
 const after={...item,status:body.action==='archive'?'archived':before?.status||'active'};
 const eventId=crypto.randomUUID(),action=!before?'resource added':body.action==='archive'?'resource archived':'resource updated';
 const detail=JSON.stringify({resourceId:id,reason:String(body.reason||'List details updated').slice(0,1500),before,after});
 if(!before){await db.batch([db.prepare('INSERT INTO resources (id,work_id,type,name,details,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id,work.id,item.type,item.name,JSON.stringify(item.details),'active',user.email,now,now),db.prepare('INSERT INTO audit (id,work_id,actor,action,at,detail) VALUES (?,?,?,?,?,?)').bind(eventId,work.id,user.email,action,now,detail)]);}
 else{const results=await db.batch([db.prepare('INSERT INTO audit (id,work_id,actor,action,at,detail) SELECT ?,?,?,?,?,? FROM resources WHERE id=? AND work_id=? AND updated_at=?').bind(eventId,work.id,user.email,action,now,detail,id,work.id,body.version),db.prepare('UPDATE resources SET name=?,details=?,status=?,updated_at=? WHERE id=? AND work_id=? AND EXISTS (SELECT 1 FROM audit WHERE id=?)').bind(item.name,JSON.stringify(item.details),after.status,now,id,work.id,eventId)]);if(!results[0].meta.changes)throw Error('This list entry changed. Refresh and try again.');}
 return Response.json({ok:true,id});}catch(e){return fail(e);}}
