// Compare only Git-managed files. Do not enumerate or print private settings.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../', import.meta.url));
const target = process.argv[2] ?? join(homedir(), '.pi/agent');
const files = execFileSync('git', ['ls-files', '-z', '--', 'pi/'], { cwd: repo, encoding: 'utf8' }).split('\0').filter(Boolean);
if (!files.length) throw Error('No tracked Pi files');
let differences = 0;
function report(name) {
  console.error('Missing or different:', name);
  differences++;
}
for (const file of files) {
  const name = file.slice(3);
  const template = name === 'settings.template.json';
  const installed = join(target, template ? 'settings.json' : name);
  try {
    const expected = readFileSync(join(repo, file));
    const actual = readFileSync(installed);
    if (template) {
      const settings = JSON.parse(actual);
      if (Object.entries(JSON.parse(expected)).some(([key, value]) => settings[key] !== value)) report(name);
    } else if (!expected.equals(actual)) report(name);
  } catch { report(name); }
}
for (const old of ['extensions/claude-footer.ts', 'extensions/auto-compact-400k.ts', 'extensions/corral-watch.ts']) {
  if (existsSync(join(target, old))) { console.error('Old extension still present:', old); differences++; }
}
console.log(`${files.length} managed files checked; ${differences} differences`);
process.exitCode = differences ? 1 : 0;
