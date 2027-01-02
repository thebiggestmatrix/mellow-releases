import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeOf, keyIn, keyName, makeCode, seal, showCode, unseal } from '../../src/main/sync-code.ts';

test('a code is long, random and survives being copied by hand', () => {
  const codes = new Set(Array.from({ length: 2_000 }, makeCode));
  assert.equal(codes.size, 2_000);
  for (const code of codes) {
    assert.match(code, /^[0-9A-HJKMNP-TV-Z]{25}$/);
    assert.equal(codeOf(showCode(code)), code);
    assert.equal(codeOf(` ${showCode(code).toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l')} `), code);
  }
});

for (const wrong of [undefined, 5, {}, '', 'abc', 'U'.repeat(25), '0'.repeat(24), '0'.repeat(26), '0'.repeat(10_000)]) {
  test(`this is not a code: ${String(wrong).slice(0, 30)}`, () => assert.equal(codeOf(wrong), ''));
}

test('a sealed file opens only with its code and gives nothing away', () => {
  const [code, other] = [makeCode(), makeCode()];
  const content = { secret: 'https://private.pl/żółw' };
  const file = seal(JSON.stringify(content), code);
  const { key, data } = keyIn(file)!;
  assert.equal(key, keyName(code));
  assert.deepEqual(unseal(data, code), content);
  assert.equal(unseal(data, other), undefined);
  for (const hidden of ['private', 'secret', code, showCode(code)]) assert.ok(!file.includes(hidden));
  assert.notEqual(seal(JSON.stringify(content), code), file);
});

test('a changed, cut or foreign file is refused', () => {
  const code = makeCode();
  const { data } = keyIn(seal('{"a":1}', code))!;
  const bytes = Buffer.from(data, 'base64');
  for (let index = 0; index < bytes.length; index++) {
    const changed = Buffer.from(bytes);
    changed[index]! ^= 1;
    assert.equal(unseal(changed.toString('base64'), code), undefined);
    assert.equal(unseal(bytes.subarray(0, index).toString('base64'), code), undefined);
  }
  for (const file of ['', '{', 'null', '5', '[]', '{"mellow":"sync"}', '{"mellow":"sync","key":"../../x","data":""}', '{"mellow":"settings","key":"0000000000000000","data":""}', '{"mellow":"sync","key":"0000000000000000","data":5}']) assert.equal(keyIn(file), null, file);
});
