export const defaultWorkId='dru-cmgr';
export const defaultWork={id:defaultWorkId,name:'DRU–CMGR',description:'Catch water & retaining wall',location:'KNVH–CMGR · km 36/715–37/460'};
export const workUrl=(path,id)=>path+(path.includes('?')?'&':'?')+'work='+encodeURIComponent(id);
export function workIdFromRequest(request){return new URL(request.url).searchParams.get('work')??defaultWorkId;}
export function validateWork(input){
 const name=String(input.name||'').trim(),description=String(input.description||'').trim(),location=String(input.location||'').trim();
 if(!name||name.length>100)throw Error('Enter a work name up to 100 characters.');
 if(description.length>300||location.length>200)throw Error('Description or location is too long.');
 return {name,description,location};
}
export const workQueries={
 ownerEntries:'SELECT * FROM entries WHERE work_id=? ORDER BY date DESC, created_at DESC',
 officeEntries:"SELECT * FROM entries WHERE work_id=? AND (lower(created_by)=? OR (json_extract(data,'$.resourceId') IS NOT NULL AND json_extract(data,'$.resourceId')<>'' AND (kind='resource_charge' OR (kind='payment' AND json_extract(data,'$.direction')='Paid out')))) ORDER BY date DESC,created_at DESC",
 staffEntries:'SELECT * FROM entries WHERE work_id=? AND lower(created_by)=? ORDER BY date DESC, created_at DESC',
 entry:'SELECT * FROM entries WHERE id=? AND work_id=?',
 duplicate:"SELECT id FROM entries WHERE work_id=? AND id<>? AND kind=? AND status NOT IN ('rejected','void') AND lower(json_extract(data,'$.party'))=lower(?) AND json_extract(data,'$.reference')=?",
 attachment:'SELECT * FROM files WHERE id=? AND created_by=? AND work_id=?'
};
