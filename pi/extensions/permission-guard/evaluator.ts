import { lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, relative, resolve } from 'node:path';
import { classify, levels, protectedPath, type Risk } from './rules.ts';

export type Decision = { risk: Risk; reason: string };

export function fileRisk(path: string, cwd: string, allowTemp = false): Decision {
  const review: Decision = { risk: 'elevated', reason: 'Outside project, protected path or uncertain destination' };
  const raw = path.replace(/^@/, '').replace(/^~(?=\/|$)/, homedir());
  if (!raw || raw.startsWith('file://') || raw.split('/').includes('..')) return review;
  const target = resolve(cwd, raw);
  if (protectedPath.test(target)) return review;
  let root = cwd;
  const projectPath = relative(cwd, target);
  const outside = projectPath === '..' || projectPath.startsWith('../');
  try {
    // macOS aliases /tmp to /private/tmp. Trust only the system root, never
    // a symlink further down the path or an arbitrary TMPDIR override.
    if (outside && allowTemp && (target.startsWith('/tmp/') || target.startsWith('/private/tmp/'))) {
      // Pi normalizes Unicode spaces before opening tool paths.
      if (/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/.test(raw)) return review;
      const canonical = realpathSync('/tmp');
      if (canonical !== '/tmp' && !(process.platform === 'darwin' && canonical === '/private/tmp')) return review;
      if (target.startsWith('/tmp/')) root = '/tmp';
      else if (canonical === '/private/tmp') root = canonical;
    }
    const rel = relative(root, target);
    if (!rel || rel === '..' || rel.startsWith('../') || protectedPath.test(realpathSync(root))) return review;
    let current = root;
    for (const part of rel.split('/')) {
      current = resolve(current, part);
      const stat = lstatSync(current, { throwIfNoEntry: false });
      if (!stat) break;
      if (stat.isSymbolicLink() || (!stat.isDirectory() && (current !== target || !stat.isFile() || stat.nlink > 1))) return review;
      if (outside && (stat.uid !== process.getuid?.() || (stat.mode & 0o022) || (current === target && !stat.isFile()))) return review;
    }
  } catch { return review; }
  return { risk: 'normal', reason: root === cwd ? 'Project file' : 'Temporary file' };
}

// Recognize simple commands only. Ambiguous shell constructs require review.
export function commandRisk(command: string, cwd: string, allowRawEnter = true): Decision {
  let result: Decision = { risk: 'safe', reason: 'Inspection' };
  function note(risk: Risk, reason: string) {
    if (levels.indexOf(risk) > levels.indexOf(result.risk)) result = { risk, reason };
  }
  let words: string[] = [], word = '', quote = '', redirect = false, changedDir = false;
  function destination(path: string) {
    if (changedDir || /[~$*?{}[\\]/.test(path)) return note('elevated', 'Dynamic write destination');
    const { risk, reason } = fileRisk(path, cwd);
    note(risk, reason);
  }
  function flush() {
    if (!word) return;
    if (redirect) {
      if (word !== '/dev/null') destination(word);
      redirect = false;
    } else words.push(word);
    word = '';
  }
  let start = 0;
  function finish(end: number) {
    const segment = command.slice(start, end).trim();
    start = end + 1;
    flush();
    if (redirect) note('elevated', 'Unresolved redirection');
    redirect = false;
    if (!words.length) return;
    // Delegates must confirm session control even behind command/env wrappers or assignments.
    if (!allowRawEnter && words.some((w, i) => basename(w) === 'corral' && ['send', 'approve', 'deny'].includes(words[i + 1]))) {
      note('high', 'Control another session or answer its prompt');
    }
    const [name, ...args] = words;
    words = [];
    if (['corral', '~/.local/bin/corral', `${homedir()}/.local/bin/corral`].includes(name)) {
      if (['list', 'status', 'output', 'capture', 'stats'].includes(args[0])) return;
      // Check the original spelling: stripping quotes makes literal '$\r' look like Enter.
      const raw = segment.split(/[ \t]+/);
      if (allowRawEnter && args[0] === 'send' && raw.length === 5 && raw[1] === 'send' &&
          /^[a-f0-9]{8}(?:-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?$/i.test(raw[2]) &&
          ((raw[3] === "$'\\r'" && raw[4] === '--raw') || (raw[3] === '--raw' && raw[4] === "$'\\r'"))) {
        if (result.risk === 'elevated' && result.reason === 'Complex shell syntax') result.reason = 'Remote Enter: prompt target unverified';
        return note('elevated', 'Remote Enter: prompt target unverified');
      }
      if (['send', 'approve', 'deny'].includes(args[0])) return note('high', 'Control another session or answer its prompt');
      return note('elevated', 'Corral action');
    }
    if (name.includes('/') && !/^\/(usr\/)?bin\/[^/]+$/.test(name)) note('elevated', 'Custom executable');
    const program = basename(name);
    if (program === 'cd') {
      if (args.length !== 1 || (args[0] !== '.' && args[0] !== cwd)) changedDir = true;
      return;
    }
    if (['mkdir','touch'].includes(program) && args.every(a => !a.startsWith('-') || a === '-p')) {
      for (const path of args.filter(a => a !== '-p')) destination(path);
      return;
    }
    const decision = classify(program, args);
    if (changedDir && decision[0] === 'normal') note('elevated', 'Project task after directory change');
    note(...decision);
    if (['sudo','doas','env','command','exec'].includes(program)) {
      for (let i = 0; i < args.length; i++) {
        if (/^(-|\w+=)/.test(args[i])) continue;
        note(...classify(basename(args[i]), args.slice(i + 1)));
        break;
      }
    }
  }
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    // Bash preserves regex escapes like \( inside double quotes; they are literal arguments.
    const escape = c === '\\' && (quote !== '"' || /[$`"\\\n]/.test(command[i + 1] ?? ''));
    if (quote !== "'" && (c === '`' || escape || (c === '$' && command[i + 1] === '('))) note('elevated', 'Shell expansion or escape');
    if (quote) {
      if (c === quote) quote = '';
      else word += c;
    } else if (c === '"' || c === "'") quote = c;
    else if (';|&\n()'.includes(c)) finish(i);
    else if (c === '>' && word === '2' && !redirect && command.startsWith('>&1', i) &&
             (i === 1 || /[ \t\n;|&()]/.test(command[i - 2])) && /^(?:[ \t\n;|&()]|$)/.test(command.slice(i + 3, i + 4))) {
      // 2>&1 duplicates stdout, not a file write. Keep evaluating the command and pipeline.
      word = '';
      i += 2;
    } else if (c === '>') {
      flush();
      redirect = true;
      if (command[i + 1] === '>') i++;
    } else if (/\s/.test(c)) flush();
    else {
      if ('<{}$'.includes(c)) note('elevated', 'Complex shell syntax');
      word += c;
    }
  }
  finish(command.length);
  if (quote || !command.trim()) note('elevated', 'Incomplete command');
  return result;
}
