'use client';
import {useCallback,useEffect,useState} from 'react';
import {MessageCircle,Paperclip,RefreshCw} from 'lucide-react';
import {forms} from '../lib/domain.mjs';
import {workUrl} from '../lib/works.mjs';

type Field={key:string;label:string;type:string;options:string[]|null;required:boolean};
type Contact={phone:string;name:string;active:string};
type Incoming={id:string;phone:string;sender_name:string;kind:string;body:string;sent_at:string;media_state:string;media_error:string|null;file_id:string|null;file_name:string|null;state:string;entry_id:string|null;suggestedAmount:number|null};
const inIndia=(date:string)=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(date));
const entryDate=(date:string)=>new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Kolkata'}).format(new Date(date));

export default function WhatsAppInbox({workId,onChanged,onReview}:{workId:string;onChanged:()=>void;onReview:()=>void}){
 const [contacts,setContacts]=useState<Contact[]>([]),[messages,setMessages]=useState<Incoming[]>([]),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[selected,setSelected]=useState<Incoming|null>(null),[filter,setFilter]=useState('pending');
 const endpoint=workUrl('/api/whatsapp/inbox',workId);
 const load=useCallback(async()=>{setLoading(true);try{const response=await fetch(endpoint,{cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error||'Unable to load inbox');setContacts(data.contacts);setMessages(data.messages);setError('');}catch(e){setError(e instanceof Error?e.message:'Unable to load inbox');}finally{setLoading(false);}},[endpoint]);
 useEffect(()=>{void load();},[load]);
 async function mutate(body:Record<string,unknown>,success:string){
  setBusy(true);setError('');setNotice('');
  try{const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),data=await response.json();if(!response.ok)throw Error(data.error||'Request failed');setNotice(success);if(body.action==='convert'){setSelected(null);onChanged();}await load();return true;}
  catch(e){setError(e instanceof Error?e.message:'Request failed');return false;}
  finally{setBusy(false);}
 }
 const visible=messages.filter(m=>filter==='all'||m.state===filter);
 return <>
  <div className="page-heading"><div><div className="eyebrow">WHATSAPP CLOUD API</div><h1>WhatsApp inbox</h1><p>Register senders for this work and review the bills and expenses they send to your dedicated business number.</p></div><button className="button" onClick={()=>void load()} disabled={loading||busy}><RefreshCw size={16}/>Refresh</button></div>
  {error&&<p className="form-error" role="alert">{error}</p>}
  {notice&&<div className="notice-banner neutral" role="status">{notice}</div>}
  <section className="card section-gap-bottom">
    <div className="card-head"><div><h2>Registered senders</h2><p>Only these numbers are accepted. Registration does not grant website access.</p></div><span>{contacts.filter(c=>c.active==='yes').length} active</span></div>
    <div className="wa-content">
      <form className="wa-register" onSubmit={async e=>{e.preventDefault();const form=e.currentTarget,fd=new FormData(form);if(await mutate({action:'register',phone:fd.get('phone'),name:fd.get('name')},'Sender registered.'))form.reset();}}>
        <label className="field">Name<input name="name" required maxLength={120} placeholder="Site supervisor name"/></label>
        <label className="field">Mobile number<input name="phone" type="tel" required maxLength={25} placeholder="+91 or 10-digit Indian number"/></label>
        <button className="button primary" disabled={busy}>Register sender</button>
      </form>
      {contacts.map(c=><div className="wa-contact" key={c.phone}><div><strong>{c.name}</strong><small>{c.phone} · {c.active==='yes'?'Active':'Disabled'}</small></div><button className="button" disabled={busy} onClick={()=>void mutate(c.active==='yes'?{action:'deactivate',phone:c.phone}:{action:'register',phone:c.phone,name:c.name},c.active==='yes'?'Sender disabled.':'Sender enabled.')}>{c.active==='yes'?'Disable':'Enable'}</button></div>)}
      {!contacts.length&&!loading&&<p className="help">Add a sender before attempting a WhatsApp test.</p>}
    </div>
  </section>
  <section className="card section-gap-bottom">
   <div className="card-head"><div><h2>Incoming messages</h2><p>Latest 100 · Originals remain separate from approved accounting records.</p></div><select aria-label="Filter messages" value={filter} onChange={e=>setFilter(e.target.value)}>{[['pending','Awaiting review'],['converted','Converted'],['dismissed','Dismissed'],['all','All messages']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div>
   <div className="wa-content">
    {loading&&!messages.length?<p>Loading messages…</p>:!visible.length?<div className="empty"><MessageCircle size={28}/><h3>No {filter==='pending'?'pending ':''}messages</h3><p>Messages appear here after a registered sender contacts the configured WhatsApp number.</p></div>:visible.map(m=><article className="wa-message" key={m.id}>
     <div className="wa-contact"><div><strong>{m.sender_name}</strong><small>{m.phone} · {inIndia(m.sent_at)} IST</small></div><span className="badge">{m.state}</span></div>
     <p className="wa-message-body">{m.body||'(Bill without caption)'}</p>
     {m.file_id&&<a className="attachment" href={workUrl('/api/files?id='+encodeURIComponent(m.file_id),workId)} target="_blank" rel="noreferrer"><Paperclip size={16}/>View original bill</a>}
     {m.media_state==='pending'&&<p className="help">Bill download pending; awaiting retry from Meta. Conversion is disabled.</p>}
     {m.media_state==='unavailable'&&<p className="form-error">{m.media_error}. Verify independently before entering any values.</p>}
     {m.suggestedAmount!==null&&<p className="help">Amount mentioned: ₹{m.suggestedAmount.toLocaleString('en-IN')} (not verified)</p>}
     {m.state==='pending'&&<div className="wa-actions"><button className="button primary" disabled={busy||m.media_state==='pending'} onClick={()=>setSelected(m)}>Create expense entry</button><button className="button" disabled={busy} onClick={()=>void mutate({action:'dismiss',id:m.id},'Message dismissed, original retained.')}>Dismiss</button></div>}
     {m.state==='converted'&&<button className="text-button" onClick={onReview}>Open review queue</button>}
    </article>)}
   </div>
  </section>
  {selected&&<ExpenseEditor key={selected.id} message={selected} busy={busy} onClose={()=>setSelected(null)} onSubmit={(body)=>mutate({action:'convert',id:selected.id,...body},'Expense entry submitted. Approve it in the review queue to include it in totals.')} error={error}/>}
 </>;
}
function ExpenseEditor({message,busy,onClose,onSubmit,error}:{message:Incoming;busy:boolean;onClose:()=>void;onSubmit:(body:Record<string,unknown>)=>Promise<boolean>;error:string}){
 const [kind,setKind]=useState<'invoice'|'payment'>('invoice');
 const fields=(forms[kind].fields as Field[]).filter(f=>!['resourceId','direction'].includes(f.key));
 return <div className="modal-backdrop" onClick={()=>!busy&&onClose()}><section className="modal" role="dialog" aria-modal="true" aria-label="Create WhatsApp expense entry" onClick={e=>e.stopPropagation()}>
  <div className="modal-head"><h2>Create expense entry</h2><p>Original submission by {message.sender_name}. Confirm every value from the bill or message. This is not yet an approved entry.</p></div>
  <form onSubmit={async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);const data=Object.fromEntries(fields.map(f=>[f.key,fd.get(f.key)||'']));await onSubmit({kind,date:fd.get('date'),data:{...data,...(kind==='payment'?{direction:'Paid out'}:{})},notes:fd.get('notes')});}}>
   <div className="modal-body">
    <p className="wa-message-body">{message.body||'(Bill without caption)'}</p>
    <label className="field">Entry type<select value={kind} onChange={e=>setKind(e.target.value as 'invoice'|'payment')}><option value="invoice">Supplier invoice / amount due</option><option value="payment">Outgoing payment / already paid</option></select></label>
    <label className="field">Entry date<input name="date" type="date" required defaultValue={entryDate(message.sent_at)}/></label>
    <div key={kind}>
    {fields.map(f=><label className="field" key={f.key}>{f.label}{f.required?' *':''}{f.options?<select name={f.key} required={f.required} defaultValue=""><option value="">Select…</option>{f.options.filter(o=>f.key!=='purpose'||!['Staff advance','Equipment advance','Project receipt'].includes(o)).map(o=><option key={o}>{o}</option>)}</select>:<input name={f.key} required={f.required} type={f.type==='number'?'number':f.type==='date'?'date':'text'} min={f.type==='number'?'0.01':undefined} step={f.type==='number'?'0.01':undefined} defaultValue={f.key==='amount'?message.suggestedAmount??'':undefined} maxLength={1000}/>}</label>)}
    </div>
    <label className="field">Review note (optional)<textarea name="notes" maxLength={700}/></label>
    {error&&<p className="form-error" role="alert">{error}</p>}
   </div>
   <div className="modal-actions"><button type="button" className="button" disabled={busy} onClick={onClose}>Cancel</button><button className="button primary" disabled={busy}>{busy?'Submitting…':'Submit to review'}</button></div>
  </form>
 </section></div>;
}
