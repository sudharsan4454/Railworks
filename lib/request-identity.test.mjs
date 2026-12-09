import test from 'node:test';
import assert from 'node:assert/strict';
import {identityFromHeaders} from './request-identity.mjs';

test('accepts Sites verified email when the platform omits user ID', () => {
  const user = identityFromHeaders(new Headers({'oai-authenticated-user-email':' Office@Example.test '}));
  assert.equal(user.email, 'office@example.test');
  assert.equal(user.userId, 'email:office@example.test');
  assert.equal(user.displayName, 'office@example.test');
});
test('retains platform user ID and decodes full name', () => {
  const user = identityFromHeaders(new Headers({
    'oai-authenticated-user-id':'user123',
    'oai-authenticated-user-email':'office@example.test',
    'oai-authenticated-user-full-name':'Site%20Office',
    'oai-authenticated-user-full-name-encoding':'percent-encoded-utf-8'
  }));
  assert.equal(user.userId, 'user123');
  assert.equal(user.fullName, 'Site Office');
});
test('rejects anonymous requests and untrusted email headers', () => {
  for(const values of [{},{'oai-authenticated-user-id':'user123'},
    {'email':'office@example.test'}, {'x-user-email':'office@example.test'},
    {'oai-authenticated-user-email':' '}]) {
    assert.equal(identityFromHeaders(new Headers(values)), null);
  }
});
test('malformed display name cannot break login', () => {
  const user = identityFromHeaders(new Headers({
    'oai-authenticated-user-email':'office@example.test',
    'oai-authenticated-user-full-name':'%ZZ',
    'oai-authenticated-user-full-name-encoding':'percent-encoded-utf-8'
  }));
  assert.equal(user.displayName, 'office@example.test');
});
