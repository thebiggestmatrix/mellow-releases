import type { MessageKey } from './i18n.ts';

export const crashed = 0;
export const flooded = 1;

export function errorText(code: number): MessageKey {
  if (code === crashed) return 'errorCrashed';
  if (code === flooded) return 'errorFlooded';
  if (code === -105 || code === -137) return 'errorNotFound';
  if (code === -106) return 'errorOffline';
  if (code === -7 || code === -118) return 'errorTimeout';
  if (code === -200) return 'errorCertificateName';
  if (code === -201) return 'errorCertificateDate';
  if (code === -107 || (code <= -200 && code > -300)) return 'errorCertificate';
  return 'errorOther';
}
