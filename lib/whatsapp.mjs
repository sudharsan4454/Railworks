// Server-side helpers for the official WhatsApp Cloud API. Never import into a client component.
import {validateEntry} from './domain.mjs';

export const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
const MAX_EVENT_BYTES = 1024 * 1024;
const MEDIA_TYPES = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};
const encoder = new TextEncoder();
const json = (body, status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const statusError = (message, status) => Object.assign(new Error(message), {status});
const phonePattern = /^[1-9][0-9]{7,14}$/;
export function normalizePhone(value, assumeIndia=false) {
  if (typeof value !== 'string' || !/^\+?[0-9 ()-]+$/.test(value.trim())) return null;
  const raw = value.trim(), digits = raw.replace(/[^0-9]/g,'');
  const normalized = assumeIndia && !raw.startsWith('+') && /^[6-9]\d{9}$/.test(digits) ? '91'+digits : digits;
  return phonePattern.test(normalized) ? '+'+normalized : null;
}

async function boundedBytes(body, limit) {
  if (!body) return new Uint8Array();
  const reader = body.getReader(); const chunks=[]; let length=0;
  try {
    for (;;) {
      const {done,value}=await reader.read(); if(done) break;
      length+=value.byteLength; if(length>limit){await reader.cancel();throw statusError('Payload too large',413);}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const result=new Uint8Array(length);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}
  return result;
}

export async function verifySignature(secret, bytes, signature) {
  if (!secret || typeof signature!=='string' || !/^sha256=[0-9a-fA-F]{64}$/.test(signature)) return false;
  const supplied=Uint8Array.from(signature.slice(7).match(/../g), value=>Number.parseInt(value,16));
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,supplied,bytes);
}
export function parseMessages(payload, phoneNumberId) {
  const messages=[];
  if (payload?.object!=='whatsapp_business_account' || !phoneNumberId || !Array.isArray(payload.entry)) return messages;
  for (const entry of payload.entry) {
    for (const change of Array.isArray(entry?.changes)?entry.changes:[]) {
      const value=change?.value;
      if(change?.field!=='messages'||value?.messaging_product!=='whatsapp'||String(value?.metadata?.phone_number_id)!==phoneNumberId)continue;
      for(const msg of Array.isArray(value.messages)?value.messages:[]){
        if(typeof msg?.id!=='string'||!/^wamid\.[a-zA-Z0-9+/=_-]{1,500}$/.test(msg.id))continue;
        // This pilot accepts direct messages to the business number, not group messages.
        if(msg.group_id||msg.group||msg.context?.group_id)continue;
        const phone=normalizePhone(msg.from), ts=Number(msg.timestamp);
        if(!phone||!Number.isSafeInteger(ts)||ts<=0||ts>4102444800)continue;
        const type=msg.type;
        if(!['text','image','document'].includes(type))continue;
        const media=type==='text'?null:msg[type];
        if(type!=='text'&&(!media||typeof media.id!=='string'||!/^\d{1,40}$/.test(media.id)))continue;
        const body=type==='text'?msg.text?.body:media?.caption;
        messages.push({id:msg.id,phone,type,sentAt:new Date(ts*1000).toISOString(),body:typeof body==='string'?body.slice(0,12000):'',mediaId:media?.id??null,declaredMime:media?.mime_type??null});
      }
    }
  }
  return messages;
}

export function suggestedAmount(text) {
  // Only use an explicitly marked INR amount, and only when there is exactly one.
  const amounts=[...String(text).matchAll(/(?:₹\s*|\b(?:INR|Rs\.?)\s*)(\d[\d,]*(?:\.\d{1,2})?)(?![\d.,])/gi)];
  if(amounts.length!==1)return null;
  const raw=amounts[0][1];if(!/^\d+(?:\.\d{1,2})?$/.test(raw) && !/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(raw)&&!/^\d{1,2}(?:,\d{2})*,\d{3}(?:\.\d{1,2})?$/.test(raw))return null;
  const amount=Number(raw.replaceAll(',',''));return Number.isFinite(amount)&&amount>0&&amount<=1e10?amount:null;
}

const validMime=(type,mime)=>type==='image'?['image/jpeg','image/png','image/webp'].includes(mime):type==='document'&&mime==='application/pdf';
function hasMagic(bytes,mime){
  const starts=(numbers,offset=0)=>numbers.every((v,i)=>bytes[offset+i]===v);
  if(mime==='image/jpeg')return starts([255,216,255]);
  if(mime==='image/png')return starts([137,80,78,71,13,10,26,10]);
  if(mime==='image/webp')return starts([82,73,70,70])&&starts([87,69,66,80],8);
  return mime==='application/pdf'&&starts([37,80,68,70,45]);
}
async function shaHex(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');}
async function downloadMedia(env, msg, fetcher) {
  if(!env.WHATSAPP_ACCESS_TOKEN||!/^v\d+\.\d+$/.test(env.WHATSAPP_GRAPH_VERSION||''))throw Error('Media configuration missing');
  if(msg.declaredMime&&!validMime(msg.type,msg.declaredMime))throw statusError('Unsupported bill format',415);
  const opts={headers:{Authorization:'Bearer '+env.WHATSAPP_ACCESS_TOKEN},redirect:'error',signal:AbortSignal.timeout(12000)};
  const metadata=await fetcher('https://graph.facebook.com/'+env.WHATSAPP_GRAPH_VERSION+'/'+msg.mediaId+'?phone_number_id='+encodeURIComponent(env.WHATSAPP_PHONE_NUMBER_ID),opts);
  if(!metadata.ok)throw Error('Media metadata request failed');
  const meta=JSON.parse(new TextDecoder().decode(await boundedBytes(metadata.body,65536)));
  const mime=meta.mime_type;
  if(!validMime(msg.type,mime))throw statusError('Unsupported bill format',415);
  if(!Number.isSafeInteger(Number(meta.file_size))||Number(meta.file_size)<1||Number(meta.file_size)>MAX_MEDIA_BYTES)throw statusError('Bill must be 8 MB or smaller',413);
  const url=new URL(meta.url);
  if(url.protocol!=='https:'||url.hostname!=='lookaside.fbsbx.com'||url.username||url.password||url.port)throw Error('Unexpected Meta media host');
  const response=await fetcher(url,opts);
  if(!response.ok)throw Error('Media download failed');
  const bytes=await boundedBytes(response.body,MAX_MEDIA_BYTES);
  if(bytes.length!==Number(meta.file_size)||!hasMagic(bytes,mime))throw statusError('Invalid bill file',415);
  if(meta.sha256&&typeof meta.sha256==='string'){
    // Meta may provide a hex digest or base64 SHA-256 digest.
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    const hex=Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('');
    const base64=btoa(String.fromCharCode(...digest));
    if(meta.sha256.toLowerCase()!==hex&&meta.sha256!==base64)throw statusError('Bill checksum mismatch',415);
  }
  return {mime,bytes};
}

export async function ingestMessage(env,msg,fetcher=fetch) {
  const db=env.DB;
  // An existing event retains the original work/name. Never remap a redelivery.
  let row=await db.prepare('SELECT * FROM whatsapp_messages WHERE id=?').bind(msg.id).first();
  if(!row){
    const contact=await db.prepare("SELECT c.* FROM whatsapp_contacts c JOIN works w ON w.id=c.work_id WHERE c.phone=? AND c.active='yes'").bind(msg.phone).first();
    if(!contact)return 'unregistered'; // Data minimization: do not retain unknown senders or download their bills.
    const now=new Date().toISOString();
    await db.prepare("INSERT OR IGNORE INTO whatsapp_messages (id,work_id,phone,sender_name,kind,body,sent_at,received_at,media_id,media_mime,media_state) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(msg.id,contact.work_id,msg.phone,contact.name,msg.type,msg.body,msg.sentAt,now,msg.mediaId,msg.declaredMime,msg.mediaId?'pending':'none').run();
    row=await db.prepare('SELECT * FROM whatsapp_messages WHERE id=?').bind(msg.id).first();
  }
  if(!row || row.phone!==msg.phone)return 'ignored';
  if(row.media_state!=='pending'||row.state!=='pending')return 'stored';
  const stored={id:row.id,mediaId:row.media_id,declaredMime:row.media_mime,type:row.kind};
  try{
    const {mime,bytes}=await downloadMedia(env,stored,fetcher);
    const fileId='wa-'+await shaHex(encoder.encode(row.id)), name='WhatsApp-bill.'+MEDIA_TYPES[mime];
    await env.BUCKET.put(fileId,bytes,{httpMetadata:{contentType:mime}});
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO files (id,work_id,name,type,created_by) VALUES (?,?,?,?,?)').bind(fileId,row.work_id,name,mime,'whatsapp@railworks.invalid'),
      db.prepare("UPDATE whatsapp_messages SET media_state='ready',file_id=?,file_name=?,media_mime=?,media_error=NULL WHERE id=? AND media_state='pending'").bind(fileId,name,mime,row.id)
    ]);
  }catch(error){
    const permanent=error?.status===413||error?.status===415;
    await db.prepare("UPDATE whatsapp_messages SET media_state=?,media_error=? WHERE id=? AND media_state='pending'").bind(permanent?'unavailable':'pending',permanent?error.message:'Media retrieval failed; awaiting retry',row.id).run();
    if(!permanent)throw Error('Temporary media retrieval failure');
  }
  return 'stored';
}

export async function handleWebhook(request,env,fetcher=fetch) {
  if(!env.WHATSAPP_VERIFY_TOKEN||!env.WHATSAPP_APP_SECRET||!/^\d+$/.test(env.WHATSAPP_PHONE_NUMBER_ID||'')||!env.DB||!env.BUCKET)return json({error:'WhatsApp integration not configured'},503);
  if(request.method==='GET'){
    const params=new URL(request.url).searchParams;
    const challenge=params.get('hub.challenge');
    if(params.get('hub.mode')==='subscribe'&&params.get('hub.verify_token')===env.WHATSAPP_VERIFY_TOKEN&&challenge&&/^\d{1,100}$/.test(challenge))return new Response(challenge,{headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}});
    return json({error:'Verification failed'},403);
  }
  if(request.method!=='POST')return json({error:'Method not allowed'},405);
  try{
    const bytes=await boundedBytes(request.body,MAX_EVENT_BYTES);
    if(!await verifySignature(env.WHATSAPP_APP_SECRET,bytes,request.headers.get('x-hub-signature-256')))return json({error:'Invalid signature'},401);
    let payload;try{payload=JSON.parse(new TextDecoder().decode(bytes));}catch{return json({error:'Invalid JSON'},400);}
    const messages=parseMessages(payload,env.WHATSAPP_PHONE_NUMBER_ID);
    for(const message of messages)await ingestMessage(env,message,fetcher);
    return json({ok:true});
  }catch(error){
    if(error?.status===413)return json({error:'Payload too large'},413);
    // Do not leak private message text, tokens or signed media URLs. Meta can retry.
    return json({error:'Temporary processing failure'},503);
  }
}

export async function registerContact(db,workId,body){
  const phone=normalizePhone(body.phone,true),name=typeof body.name==='string'?body.name.trim():'';
  if(!phone||!name||name.length>120)throw Error('Enter a valid mobile number and name.');
  const existing=await db.prepare('SELECT work_id FROM whatsapp_contacts WHERE phone=?').bind(phone).first();
  if(existing&&existing.work_id!==workId)throw Error('This number is registered to another work. Use a distinct number per work for the pilot.');
  await db.prepare("INSERT INTO whatsapp_contacts (phone,work_id,name,active,updated_at) VALUES (?,?,?,'yes',?) ON CONFLICT(phone) DO UPDATE SET name=excluded.name,active='yes',updated_at=excluded.updated_at WHERE whatsapp_contacts.work_id=excluded.work_id").bind(phone,workId,name,new Date().toISOString()).run();
  const saved=await db.prepare('SELECT work_id FROM whatsapp_contacts WHERE phone=?').bind(phone).first();
  if(saved?.work_id!==workId)throw Error('Number belongs to another work.');
}
export async function deactivateContact(db,workId,body){
  const phone=normalizePhone(body.phone,true);if(!phone)throw Error('Enter a valid number.');
  await db.prepare("UPDATE whatsapp_contacts SET active='no',updated_at=? WHERE phone=? AND work_id=?").bind(new Date().toISOString(),phone,workId).run();
}
export async function getInbox(db,workId){
  const contacts=await db.prepare('SELECT phone,name,active FROM whatsapp_contacts WHERE work_id=? ORDER BY name,phone').bind(workId).all();
  const messages=await db.prepare('SELECT id,phone,sender_name,kind,body,sent_at,received_at,media_state,media_error,file_id,file_name,state,entry_id FROM whatsapp_messages WHERE work_id=? ORDER BY received_at DESC,id DESC LIMIT 100').bind(workId).all();
  return {contacts:contacts.results,messages:messages.results.map(row=>({...row,suggestedAmount:suggestedAmount(row.body)}))};
}
export async function dismissMessage(db,workId,id){
  await db.prepare("UPDATE whatsapp_messages SET state='dismissed' WHERE id=? AND work_id=? AND state='pending'").bind(id,workId).run();
}
export async function convertMessage(db,workId,user,body){
  if(user?.role!=='owner')throw Error('FORBIDDEN');
  if(typeof body.id!=='string')throw Error('Choose an incoming message.');
  const row=await db.prepare('SELECT * FROM whatsapp_messages WHERE id=? AND work_id=?').bind(body.id,workId).first();
  if(!row||row.state==='dismissed')throw Error('Message not found or dismissed.');
  if(row.entry_id)return {id:row.entry_id,alreadyConverted:true};
  if(row.media_state==='pending')throw Error('Bill download is still pending.');
  if(!['invoice','payment'].includes(body.kind))throw Error('Choose invoice or outgoing payment.');
  if(body.kind==='payment'&&(body.data?.direction!=='Paid out'||!['Invoice settlement','Supplier advance','Labour payment','Equipment payment','Other'].includes(body.data?.purpose)))throw Error('Only outgoing, non-resource-linked payments are supported by this pilot.');
  const notes=('WhatsApp submission from '+row.sender_name+' ('+row.phone+')\nMessage ID: '+row.id+'\n'+row.body).slice(0,2200)+(body.notes?'\nReview note: '+String(body.notes).slice(0,700):'');
  const item=validateEntry({kind:body.kind,date:body.date,reporter:'Owner',data:{...body.data,resourceId:''},notes});
  if(Number(item.data.amount)<=0)throw Error('Amount must be more than zero.');
  const id=crypto.randomUUID(), now=new Date().toISOString(), auditId=crypto.randomUUID();
  const attachment=row.file_id?JSON.stringify({id:row.file_id,name:row.file_name}):null;
  // D1 batch is atomic; conditional insert controls duplicate submissions and invoice references.
  const results=await db.batch([
    db.prepare(`INSERT INTO entries (id,work_id,kind,date,reporter,data,notes,status,attachment,created_by,created_at)
      SELECT ?,?,?,?,?,?,?,'submitted',?,?,? FROM whatsapp_messages m
      WHERE m.id=? AND m.work_id=? AND m.state='pending' AND m.entry_id IS NULL AND m.media_state<>'pending'
      AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.work_id=m.work_id AND e.kind=? AND e.status NOT IN ('rejected','void') AND lower(json_extract(e.data,'$.party'))=lower(?) AND json_extract(e.data,'$.reference')=?)`).bind(id,workId,item.kind,item.date,item.reporter,JSON.stringify(item.data),item.notes,attachment,user.email,now,row.id,workId,item.kind,item.data.party,item.data.reference),
    db.prepare("INSERT INTO audit (id,work_id,entry_id,actor,action,at,detail) SELECT ?,?,?,?,'submitted',?,? WHERE EXISTS(SELECT 1 FROM entries WHERE id=?)").bind(auditId,workId,id,user.email,now,'WhatsApp submission '+row.id,id),
    db.prepare("UPDATE whatsapp_messages SET state='converted',entry_id=? WHERE id=? AND work_id=? AND state='pending' AND EXISTS(SELECT 1 FROM entries WHERE id=?)").bind(id,row.id,workId,id)
  ]);
  if(!results[0]?.meta?.changes){
    const current=await db.prepare('SELECT entry_id FROM whatsapp_messages WHERE id=? AND work_id=?').bind(row.id,workId).first();
    if(current?.entry_id)return {id:current.entry_id,alreadyConverted:true};
    throw Error('Message already changed or a matching party and reference exists. Check the register.');
  }
  return {id,alreadyConverted:false};
}
