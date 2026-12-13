// The app version lives in two files that must match: VERSION in sw.js (makes installed apps update) and
// APP_VERSION in config.js (shown in Settings).
//   node tools/version.mjs        check that they match (CI)
//   node tools/version.mjs 1.1    set both (and package.json)
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const files = {
  sw: [path.join(root, 'sw.js'), /const VERSION = '([^']+)';/],
  config: [path.join(root, 'config.js'), /export const APP_VERSION = '([^']+)';/],
};
const read = ([file, re]) => re.exec(fs.readFileSync(file, 'utf8'))?.[1];

const next = process.argv[2];
if (!next) {
  const sw = read(files.sw), config = read(files.config);
  if (!sw || sw !== config) {
    console.error(`Version mismatch: sw.js VERSION = ${sw}, config.js APP_VERSION = ${config}. Run: npm run set-version -- <x.y>`);
    process.exit(1);
  }
  console.log(`Version ${sw} (sw.js and config.js match)`);
} else {
  if (!/^\d+\.\d+(\.\d+)?$/.test(next)) { console.error('Use a version like 1.1 or 2.0'); process.exit(1); }
  for (const [file, re] of Object.values(files)) {
    const s = fs.readFileSync(file, 'utf8');
    if (!re.test(s)) { console.error(`No version line found in ${file}`); process.exit(1); }
    fs.writeFileSync(file, s.replace(re, (m, v) => m.replace(v, next)));
  }
  const pkgFile = path.join(root, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  pkg.version = next.split('.').length === 2 ? `${next}.0` : next;
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
  console.log(`Version set to ${next} in sw.js, config.js and package.json`);
}
