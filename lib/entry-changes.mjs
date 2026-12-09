export const reportingPeople=['Supervisor','Owner','Office'];
// Both statements run in one database transaction. A stale form changes nothing.
export function changeStatements(before,after,event,version){
 return [
  {sql:"INSERT INTO audit (id,work_id,entry_id,actor,action,at,detail) SELECT ?,?,?,?,?,?,? FROM entries WHERE id=? AND work_id=? AND status!='void' AND (SELECT id FROM audit WHERE entry_id=entries.id ORDER BY rowid DESC LIMIT 1) IS ?",values:[event.id,before.work_id||'dru-cmgr',before.id,event.actor,event.action,event.at,JSON.stringify({reason:event.reason,before,after}),before.id,before.work_id||'dru-cmgr',version]},
  {sql:'UPDATE entries SET date=?,reporter=?,data=?,notes=?,status=?,review_note=?,reviewed_by=?,reviewed_at=? WHERE id=? AND work_id=? AND EXISTS (SELECT 1 FROM audit WHERE id=?)',values:[after.date,after.reporter,after.data,after.notes,after.status,after.review_note,after.reviewed_by,after.reviewed_at,before.id,before.work_id||'dru-cmgr',event.id]}
 ];
}
