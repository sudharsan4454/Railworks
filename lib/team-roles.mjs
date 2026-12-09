export const entryRoles = ['owner', 'supervisor', 'office'];
export function resolveRole(email, primaryOwnerEmail, memberRole) {
  if (email.toLowerCase() === primaryOwnerEmail.toLowerCase()) return 'owner';
  return [...entryRoles, 'viewer'].includes(memberRole) ? memberRole : null;
}
export function canAssignRole(actorRole, email, role, primaryOwnerEmail) {
  return actorRole === 'owner' && [...entryRoles,'viewer'].includes(role) &&
    (email.toLowerCase() !== primaryOwnerEmail.toLowerCase() || role === 'owner');
}
export function teamMembers(members, primaryOwnerEmail) {
  return [{email:primaryOwnerEmail, name:'Project owner', role:'owner'},
    ...members.filter(m => m.email.toLowerCase() !== primaryOwnerEmail.toLowerCase())];
}
