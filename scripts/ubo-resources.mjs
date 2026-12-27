import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const source = path.resolve(process.argv[2], 'src');
const load = (file) => import(pathToFileURL(path.join(source, 'js', file)).href);
const [{ builtinScriptlets }, { default: standIns }] = await Promise.all([load('resources/scriptlets.js'), load('redirect-resources.js')]);
const mimes = { '.js': 'application/javascript', '.gif': 'image/gif', '.png': 'image/png', '.mp3': 'audio/mp3', '.mp4': 'video/mp4', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.xml': 'text/xml', '.txt': 'text/plain', '': 'text/plain' };

const scripts = builtinScriptlets.map(({ name, aliases = [], dependencies = [], requiresTrust, fn }) => ({
  name,
  aliases,
  kind: { mime: name.endsWith('.fn') ? 'fn/javascript' : 'application/javascript' },
  dependencies,
  ...(requiresTrust ? { permission: 1 } : {}),
  content: fn.toString(),
}));
const files = [...standIns].filter(([, { params }]) => !params).map(([name, { alias = [] }]) => {
  const mime = mimes[path.extname(name)];
  if (!mime) throw new Error(`Unknown kind of stand-in: ${name}`);
  return { name, aliases: [alias].flat(), kind: { mime }, content: readFileSync(path.join(source, 'web_accessible_resources', name)).toString('base64') };
});
process.stdout.write(JSON.stringify({ scripts, files }));
