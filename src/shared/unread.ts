const leading = /^[([](\d[\d\s.,]{0,9})(\+?)[)\]](?=\s|$)/;
const inside = /^[^()[\]]{1,60}\((\d[\d\s.,]{0,9})(\+?)\)(?=$|\s+[-–—|·•])/;
const year = /^(19|20)\d\d$/;
const most = 99;

export function unreadIn(title: string): string {
  const start = title.slice(0, 100).trim();
  const middle = inside.exec(start);
  const [, digits = '', plus = ''] = leading.exec(start) ?? (middle && !year.test(middle[1]!) ? middle : []);
  const count = Number(digits.replace(/\D/g, ''));
  return count > most ? `${most}+` : count ? count + plus : '';
}
