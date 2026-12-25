import {env} from 'cloudflare:workers';
import {access,checkOrigin,fail} from '../../../../lib/access';
import {requireWork} from '../../../../lib/work-access';
import {registerContact,deactivateContact,getInbox,dismissMessage,convertMessage} from '../../../../lib/whatsapp.mjs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','Vary':'Cookie'};
export async function GET(request:Request){
 try{const user=await access();if(user.role!=='owner')throw Error('FORBIDDEN');const work=await requireWork(request);
 return Response.json(await getInbox(env.DB!,work.id),{headers});
 }catch(e){return fail(e);}
}
export async function POST(request:Request){
 try{checkOrigin(request);const user=await access();if(user.role!=='owner')throw Error('FORBIDDEN');const work=await requireWork(request);
 const body:any=await request.json();
 if(body.action==='register')await registerContact(env.DB!,work.id,body);
 else if(body.action==='deactivate')await deactivateContact(env.DB!,work.id,body);
 else if(body.action==='dismiss')await dismissMessage(env.DB!,work.id,body.id);
 else if(body.action==='convert')return Response.json(await convertMessage(env.DB!,work.id,user,body),{headers});
 else throw Error('Unknown action');
 return Response.json({ok:true},{headers});
 }catch(e){return fail(e);}
}
