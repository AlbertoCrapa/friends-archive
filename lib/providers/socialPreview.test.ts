// npx tsx lib/providers/socialPreview.test.ts
import assert from 'node:assert/strict';
import { fetchImageBase64, isPrivateAddress, isPublicUrl } from './socialPreview';

for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0']) assert.equal(isPrivateAddress(ip, 4), true, ip);
for (const ip of ['::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:169.254.169.254']) assert.equal(isPrivateAddress(ip, 6), true, ip);
assert.equal(isPrivateAddress('151.101.1.111', 4), false);
assert.equal(isPrivateAddress('2606:4700::1111', 6), false);
assert.equal(isPublicUrl('http://localhost/x'), null);
assert.equal(isPublicUrl('file:///etc/passwd'), null);
(async () => {
  // A public name that resolves to loopback (needs network; null offline too).
  assert.equal(await fetchImageBase64('http://localtest.me:3000/icon.svg'), null);
  console.log('socialPreview ok');
})();
