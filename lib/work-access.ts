import {env} from 'cloudflare:workers';
import {ownerEmail} from './project-private';
import {defaultWork,workIdFromRequest} from './works.mjs';
export async function requireWork(request:Request){
 const db=env.DB!;
 await db.prepare('INSERT OR IGNORE INTO works (id,name,description,location,created_by,created_at) VALUES (?,?,?,?,?,?)').bind(defaultWork.id,defaultWork.name,defaultWork.description,defaultWork.location,ownerEmail,new Date().toISOString()).run();
 const work=await db.prepare('SELECT id,name,description,location FROM works WHERE id=?').bind(workIdFromRequest(request)).first<{id:string,name:string,description:string,location:string}>();
 if(!work)throw Error('Work section not found. Select an existing work.');return work;
}
