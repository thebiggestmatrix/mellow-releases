import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorText } from '../../src/shared/page-error.ts';

for (const [code, key] of [
  [-105, 'errorNotFound'],
  [-137, 'errorNotFound'],
  [-106, 'errorOffline'],
  [-7, 'errorTimeout'],
  [-118, 'errorTimeout'],
  [-200, 'errorCertificateName'],
  [-201, 'errorCertificateDate'],
  [-202, 'errorCertificate'],
  [-299, 'errorCertificate'],
  [-107, 'errorCertificate'],
  [-102, 'errorOther'],
  [-300, 'errorOther'],
  [0, 'errorCrashed'],
  [1, 'errorFlooded'],
] as const) {
  test(`network error ${code} is explained as ${key}`, () => assert.equal(errorText(code), key));
}
