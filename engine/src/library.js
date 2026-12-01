import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const configPath=fileURLToPath(new URL('../output/library-config.json',import.meta.url));
let savedRoot;
try { savedRoot=JSON.parse(fs.readFileSync(configPath,'utf8')).root; } catch {}
export let libraryRoot = process.env.MIDI_LIBRARY || savedRoot || 'F:\\原琴\\谱';
export function setLibraryRoot(root) {
  if(typeof root!=='string' || !path.isAbsolute(root.trim())) throw Object.assign(new Error('请选择文件夹或填写完整路径。'),{statusCode:400});
  const resolved=fs.realpathSync(root.trim());
  if(!fs.statSync(resolved).isDirectory()) throw Object.assign(new Error('所选路径不是文件夹。'),{statusCode:400});
  const files=listLibrary(resolved);
  fs.mkdirSync(path.dirname(configPath),{recursive:true});
  fs.writeFileSync(configPath,JSON.stringify({root:resolved},null,2));
  libraryRoot=resolved;
  return {root:libraryRoot,files};
}
export function listLibrary(root = libraryRoot) {
  return fs.readdirSync(root, {withFileTypes: true})
    .filter(entry => entry.isFile() && /\.(mid|midi)$/i.test(entry.name))
    .map(entry => ({name: entry.name, bytes: fs.statSync(path.join(root, entry.name)).size}))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}
export function readLibrarySong(name, root = libraryRoot) {
  if (typeof name !== 'string' || name !== path.basename(name) || /[\\/]/.test(name) || !/\.(mid|midi)$/i.test(name)) {
    throw Object.assign(new Error('无效的 MIDI 文件名。'), {statusCode: 400});
  }
  const resolvedRoot = fs.realpathSync(root);
  const file = fs.realpathSync(path.join(root, name));
  if (path.dirname(file) !== resolvedRoot) throw new Error('文件不在谱目录中。');
  if (fs.statSync(file).size > 24 * 1024 * 1024) throw new Error('MIDI 文件不能超过 24 MB。');
  return fs.readFileSync(file);
}
