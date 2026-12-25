import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHmac} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {handleWebhook,normalizePhone,suggestedAmount,registerContact,deactivateContact,getInbox,convertMessage,dismissMessage} from './whatsapp.mjs';
import {cashTotals} from './domain.mjs';

// Real SQLite schema, D1-compatible method adapter, in-memory R2, mock Meta endpoints.
// All numbers and tokens below are synthetic and no request leaves the test process.
function fixture(){
 const sqlite=new DatabaseSync(':memory:');
 for(const name of readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())sqlite.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
 sqlite.exec("INSERT INTO works (id,name,created_by,created_at) VALUES ('dru-cmgr','Pilot','owner@test.invalid','2026-12-25'),('other','Other','owner@test.invalid','2026-12-25')");
 const db={prepare(sql){const stmt=sqlite.prepare(sql);return{bind(...args){return{first:async()=>stmt.get(...args)??null,all:async()=>({results:stmt.all(...args)}),run:async()=>({meta:{changes:stmt.run(...args).changes}})};}};},async batch(statements){sqlite.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());sqlite.exec('COMMIT');return result;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 const objects=new Map();
 const env={DB:db,BUCKET:{async put(id,bytes,options){objects.set(id,{bytes,options});}},WHATSAPP_APP_SECRET:'test-secret',WHATSAPP_VERIFY_TOKEN:'test-verify',WHATSAPP_PHONE_NUMBER_ID:'123456',WHATSAPP_ACCESS_TOKEN:'test-access-token',WHATSAPP_GRAPH_VERSION:'v25.0'};
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9p0AAAAASUVORK5CYII=','base64');
 const requested=[];
 const fetcher=async(url,options)=>{requested.push(String(url));assert.equal(options.headers.Authorization,'Bearer test-access-token');if(String(url).startsWith('https://graph.facebook.com/'))return Response.json({url:'https://lookaside.fbsbx.com/whatsapp_business/attachments/test',mime_type:'image/png',file_size:png.length});if(new URL(url).hostname==='lookaside.fbsbx.com')return new Response(png,{headers:{'Content-Type':'image/png'}});throw Error('Unexpected fetch');};
 return {sqlite,db,env,objects,fetcher,requested,png};
}
const number='919000000001', work='dru-cmgr',owner={role:'owner',email:'owner@test.invalid'};
const textMessage=(id='wamid.TEST1',from=number)=>({id,from,timestamp:'1798164000',type:'text',text:{body:'Diesel paid: ₹3,600'}});
const imageMessage=(id='wamid.IMG1')=>({id,from:number,timestamp:'1798164000',type:'image',image:{id:'99999',mime_type:'image/png',caption:'Cement bill ₹19,500'}});
const payload=(messages,phoneNumberId='123456')=>({object:'whatsapp_business_account',entry:[{id:'99',changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:phoneNumberId},messages}}]}]});
function post(env,body,signature){const raw=JSON.stringify(body);return new Request('https://railworks.test/api/whatsapp/webhook',{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':signature??'sha256='+createHmac('sha256',env.WHATSAPP_APP_SECRET).update(raw).digest('hex')},body:raw});}
async function register(f){await registerContact(f.db,work,{phone:'+91 90000 00001',name:'Test Supervisor'});}
test('normalizes Indian and international numbers, suggests only explicit unambiguous amounts',()=>{
 assert.equal(normalizePhone('9000000001',true),'+919000000001');assert.equal(normalizePhone('919000000001'),'+919000000001');assert.equal(normalizePhone('+44 7700 900001',true),'+447700900001');assert.equal(normalizePhone('abc9000000001'),null);
 assert.equal(suggestedAmount('Paid ₹1,23,456.50'),123456.5);assert.equal(suggestedAmount('₹500 and ₹1,000'),null);assert.equal(suggestedAmount('50 bags'),null);
});
test('verification challenge, forged signature, missing config and status-only event',async()=>{
 const f=fixture();
 let res=await handleWebhook(new Request('https://railworks.test/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=7654321'),f.env);
 assert.equal(res.status,200);assert.equal(await res.text(),'7654321');
 res=await handleWebhook(new Request('https://railworks.test/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=7654321'),f.env);assert.equal(res.status,403);
 await register(f);
 res=await handleWebhook(post(f.env,payload([textMessage()]),'sha256='+'00'.repeat(32)),f.env);assert.equal(res.status,401);
 assert.equal((await getInbox(f.db,work)).messages.length,0);
 assert.equal((await handleWebhook(post(f.env,payload([textMessage()])),{...f.env,WHATSAPP_APP_SECRET:''})).status,503);
 assert.equal((await handleWebhook(post(f.env,payload([])),f.env)).status,200);
});
test('registered text, duplicate delivery, unknown senders, wrong receiver and disabled contacts',async()=>{
 const f=fixture();await register(f);
 assert.equal((await handleWebhook(post(f.env,payload([textMessage(),textMessage('wamid.UNKNOWN','919000000002')])),f.env)).status,200);
 await handleWebhook(post(f.env,payload([textMessage()])),f.env);
 await handleWebhook(post(f.env,payload([textMessage('wamid.WRONG')],'999999')),f.env);
 await deactivateContact(f.db,work,{phone:number});
 await handleWebhook(post(f.env,payload([textMessage('wamid.DISABLED')])),f.env);
 const inbox=await getInbox(f.db,work);assert.equal(inbox.messages.length,1);assert.equal(inbox.messages[0].sender_name,'Test Supervisor');assert.equal(inbox.messages[0].suggestedAmount,3600);
 assert.equal((await getInbox(f.db,'other')).messages.length,0);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM entries').get().n,0);
 await assert.rejects(()=>registerContact(f.db,'other',{phone:number,name:'Other'}),/another work/);
});
test('image downloads securely and is linked to a single owner-reviewed invoice',async()=>{
 const f=fixture();await register(f);
 assert.equal((await handleWebhook(post(f.env,payload([imageMessage()])),f.env,f.fetcher)).status,200);
 assert.equal((await handleWebhook(post(f.env,payload([imageMessage()])),f.env,f.fetcher)).status,200);
 const [message]=(await getInbox(f.db,work)).messages;assert.equal(message.media_state,'ready');assert.equal(message.suggestedAmount,19500);assert.equal(f.objects.size,1);assert.equal(f.requested.length,2);assert.equal(f.objects.get(message.file_id).bytes.length,f.png.length);
 const data={party:'Test Cement',reference:'INV-001',category:'Materials',amount:19500,due:'2026-12-30',description:'Cement bags'};
 const body={id:message.id,kind:'invoice',date:'2026-12-25',data};
 await assert.rejects(()=>convertMessage(f.db,work,{...owner,role:'supervisor'},body),/FORBIDDEN/);
 await assert.rejects(()=>convertMessage(f.db,'other',owner,body),/not found/i);
 const converted=await convertMessage(f.db,work,owner,body);const duplicate=await convertMessage(f.db,work,owner,body);
 assert.equal(converted.id,duplicate.id);assert.equal(duplicate.alreadyConverted,true);
 const entry=f.sqlite.prepare('SELECT * FROM entries WHERE id=?').get(converted.id);assert.equal(entry.status,'submitted');assert.equal(JSON.parse(entry.attachment).id,message.file_id);assert.match(entry.notes,/Test Supervisor/);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit').get().n,1);assert.equal((await getInbox(f.db,work)).messages[0].state,'converted');
});
test('media failure is retryable, rejects untrusted URL and blocks conversion while missing',async()=>{
 const f=fixture();await register(f);
 const first=await handleWebhook(post(f.env,payload([imageMessage()])),f.env,async()=>Response.json({url:'https://attacker.example/bill',mime_type:'image/png',file_size:100}));
 assert.equal(first.status,503);assert.equal(f.objects.size,0);assert.equal((await getInbox(f.db,work)).messages[0].media_state,'pending');
 await assert.rejects(()=>convertMessage(f.db,work,owner,{id:'wamid.IMG1',kind:'invoice'}),/pending/);
 assert.equal((await handleWebhook(post(f.env,payload([imageMessage()])),f.env,f.fetcher)).status,200);assert.equal((await getInbox(f.db,work)).messages[0].media_state,'ready');
});
test('PDF-type document accepted; oversized and spoofed files rejected without storage',async()=>{
 const f=fixture();await register(f);
 const doc={id:'wamid.PDF',from:number,timestamp:'1798164000',type:'document',document:{id:'11111',mime_type:'application/pdf',caption:'Bill'}};
 const pdf=Buffer.from('%PDF-1.4\n%%EOF\n');const pdfFetch=async url=>String(url).startsWith('https://graph.facebook.com/')?Response.json({url:'https://lookaside.fbsbx.com/pdf',mime_type:'application/pdf',file_size:pdf.length}):new Response(pdf);
 assert.equal((await handleWebhook(post(f.env,payload([doc])),f.env,pdfFetch)).status,200);assert.equal((await getInbox(f.db,work)).messages.find(m=>m.id===doc.id).media_state,'ready');
 const oversized=imageMessage('wamid.BIG');const invalid=imageMessage('wamid.INVALID');
 await handleWebhook(post(f.env,payload([oversized])),f.env,async()=>Response.json({url:'https://lookaside.fbsbx.com/x',mime_type:'image/png',file_size:9*1024*1024}));
 await handleWebhook(post(f.env,payload([invalid])),f.env,async url=>String(url).startsWith('https://graph.facebook.com/')?Response.json({url:'https://lookaside.fbsbx.com/x',mime_type:'image/png',file_size:3}):new Response('abc'));
 const inbox=await getInbox(f.db,work);for(const id of [oversized.id,invalid.id])assert.equal(inbox.messages.find(m=>m.id===id).media_state,'unavailable');assert.equal(f.objects.size,1);
});
test('outgoing payments remain pending; duplicate financial references and dismissed messages cannot create extra entries',async()=>{
 const f=fixture();await register(f);await handleWebhook(post(f.env,payload([textMessage('wamid.PAY1'),textMessage('wamid.PAY2'),textMessage('wamid.DISMISS')])),f.env);
 const data={direction:'Paid out',party:'Fuel vendor',amount:3600,purpose:'Other',reference:'UPI-TEST-1',method:'UPI',invoice:''};
 const body={kind:'payment',date:'2026-12-25',data};
 await assert.rejects(()=>convertMessage(f.db,work,owner,{id:'wamid.PAY1',...body,data:{...data,direction:'Received'}}),/Only outgoing/);
 await convertMessage(f.db,work,owner,{id:'wamid.PAY1',...body});
 await assert.rejects(()=>convertMessage(f.db,work,owner,{id:'wamid.PAY2',...body}),/matching party/);
 await dismissMessage(f.db,work,'wamid.DISMISS');await assert.rejects(()=>convertMessage(f.db,work,owner,{id:'wamid.DISMISS',...body}),/dismissed/);
 const entries=f.sqlite.prepare('SELECT * FROM entries').all().map(e=>({...e,data:JSON.parse(e.data)}));assert.equal(entries.length,1);assert.equal(cashTotals(entries).paid,0);
 entries[0].status='approved';assert.equal(cashTotals(entries).paid,3600);
});
