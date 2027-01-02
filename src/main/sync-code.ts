import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const letters = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const length = 25;
const purpose = Buffer.from('mellow sync 1');
const ivLength = 12;
const tagLength = 16;

export const makeCode = () => [...randomBytes(length)].map((byte) => letters[byte % letters.length]).join('');
export const showCode = (code: string) => code.match(/.{1,5}/g)!.join('-');

export function codeOf(value: unknown): string {
  if (typeof value !== 'string' || value.length > 200) return '';
  const code = value.toUpperCase().replace(/[\s-]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1');
  return code.length === length && [...code].every((letter) => letters.includes(letter)) ? code : '';
}

const hash = (use: string, code: string) => createHash('sha256').update(`mellow sync ${use} ${code}`).digest();
export const keyName = (code: string) => hash('name', code).toString('hex').slice(0, 16);

export function seal(content: string, code: string): string {
  const iv = randomBytes(ivLength);
  const cipher = createCipheriv('aes-256-gcm', hash('key', code), iv, { authTagLength: tagLength }).setAAD(purpose);
  const data = Buffer.concat([iv, cipher.update(content, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return JSON.stringify({ mellow: 'sync', key: keyName(code), data: data.toString('base64') });
}

export function keyIn(file: string): { key: string; data: string } | null {
  try {
    const { mellow, key, data } = JSON.parse(file);
    return mellow === 'sync' && typeof key === 'string' && /^[0-9a-f]{16}$/.test(key) && typeof data === 'string' ? { key, data } : null;
  } catch {
    return null;
  }
}

export function unseal(data: string, code: string): unknown {
  try {
    const bytes = Buffer.from(data, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', hash('key', code), bytes.subarray(0, ivLength), { authTagLength: tagLength }).setAAD(purpose);
    decipher.setAuthTag(bytes.subarray(-tagLength));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(ivLength, -tagLength)), decipher.final()]).toString('utf8'));
  } catch {
    return undefined;
  }
}
