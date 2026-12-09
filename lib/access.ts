import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../app/chatgpt-auth';
import {ownerEmail} from './project-private';
import {membershipGrants,membershipStatements} from './membership-grants.mjs';
import {resolveRole} from './team-roles.mjs';
export async function access(){
 const user=await getChatGPTUser();if(!user)throw Error('AUTH');const db=env.DB!;if(!db)throw Error('Database unavailable');
 for(const grant of membershipGrants){const done=await db.prepare('SELECT value FROM settings WHERE key=?').bind('membership:'+grant.id).first();if(!done)await db.batch(membershipStatements(grant,ownerEmail,new Date().toISOString()).map(s=>db.prepare(s.sql).bind(...s.values)));}
 // Bound to the verified Site owner; never promote the first visitor.
 if(user.email.toLowerCase()===ownerEmail)return {...user,role:'owner'};
 const member=await db.prepare('SELECT role FROM members WHERE email=?').bind(user.email.toLowerCase()).first<{role:string}>();
 const role=resolveRole(user.email,ownerEmail,member?.role);
 if(!role)throw Error('FORBIDDEN');return {...user,role};
}
export function fail(e:unknown){const message=e instanceof Error?e.message:'Request failed';return Response.json({error:message==='AUTH'?'Sign in to enter and retrieve project records.':message==='FORBIDDEN'?'You do not have permission for this action.':message},{status:message==='AUTH'?401:message==='FORBIDDEN'?403:400,headers:{'Cache-Control':'private, no-store'}});}
export function checkOrigin(request:Request){const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)throw Error('FORBIDDEN');}
