export const contact = 'mellowcontactinc@gmail.com';
export const repository = 'thebiggestmatrix/Mellow';
export const reportWays = ['email', 'issue', 'copy'] as const;
export const longestReport = 4_000;
export const mostPictures = 5;
export const mostReportFiles = mostPictures + 1;
export const longestRecording = 30;

const longestAddress = { email: 2_000, issue: 7_000 };
const longestTitle = 80;

export const reportText = (text: string, version: string, system: string) => `${text.trim()}\n\nMellow ${version}, ${system}`;

export function reportAddress(way: 'email' | 'issue', text: string): { url: string; fits: boolean } {
  const [line = ''] = text.toWellFormed().split('\n');
  const title = encodeURIComponent(line.slice(0, longestTitle).toWellFormed());
  const base = way === 'email' ? `mailto:${contact}?subject=Mellow%3A%20${title}` : `https://github.com/${repository}/issues/new?title=${title}`;
  const body = encodeURIComponent(way === 'email' ? text.toWellFormed().replaceAll('\n', '\r\n') : text.toWellFormed());
  const url = `${base}&body=${body}`;
  const fits = url.length <= longestAddress[way];
  return { url: fits ? url : base, fits };
}
