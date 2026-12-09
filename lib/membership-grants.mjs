// Server-only provisioning from the project owner's explicit access request.
// Applied once; subsequent role changes in Project setup remain authoritative.
export const membershipGrants=[{id:'grant-20261114-gsr-entry-office',email:'gsrconstructionsgtl@gmail.com',name:'GSR Constructions',role:'office'},{id:'grant-20261116-ravi-viewer',email:'ravikiran.j12345@gmail.com',name:'Ravi',role:'viewer'},{id:'grant-20261116-gsr-owner',email:'gsrconstructionsgtl@gmail.com',name:'GSR Constructions',role:'owner'}];
export function membershipStatements(grant,actor,at){
 const key='membership:'+grant.id;
 return [
  {sql:'INSERT INTO members (email,name,role) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key=?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,role=excluded.role',values:[grant.email,grant.name,grant.role,key]},
  {sql:'INSERT INTO audit (id,actor,action,at,detail) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key=?)',values:[grant.id,actor,'member access granted',at,grant.email+': '+grant.role+' (owner requested)',key]},
  {sql:'INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)',values:[key,at]}
 ];
}
