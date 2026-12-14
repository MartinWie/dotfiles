import { lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, relative, resolve } from 'node:path';
import { classify, levels, protectedPath, type Risk } from './rules.ts';

export type Decision = { risk: Risk; reason: string };

export function fileRisk(path: string, cwd: string): Decision {
  const review: Decision = { risk: 'elevated', reason: 'Outside project, protected path or uncertain destination' };
  const raw = path.replace(/^@/, '').replace(/^~(?=\/|$)/, homedir());
  if (!raw || raw.split('/').includes('..')) return review;
  const target = resolve(cwd, raw);
  const rel = relative(cwd, target);
  if (!rel || rel === '..' || rel.startsWith('../') || protectedPath.test(target)) return review;
  try {
    if (protectedPath.test(realpathSync(cwd))) return review;
    let current = cwd;
    for (const part of rel.split('/')) {
      current = resolve(current, part);
      const stat = lstatSync(current, { throwIfNoEntry: false });
      if (!stat) break;
      if (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink > 1))) return review;
    }
  } catch { return review; }
  return { risk: 'normal', reason: 'Project file' };
}

// Recognize simple commands only. Ambiguous shell constructs require review.
export function commandRisk(command: string, cwd: string): Decision {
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
  function finish() {
    flush();
    if (redirect) note('elevated', 'Unresolved redirection');
    redirect = false;
    if (!words.length) return;
    const [name, ...args] = words;
    words = [];
    if (['corral', '~/.local/bin/corral', `${homedir()}/.local/bin/corral`].includes(name)) {
      if (['list', 'status', 'output', 'capture', 'stats'].includes(args[0])) return;
      if (args[0] === 'send' && args.length === 4 && args[2] === '$\\r' && args[3] === '--raw') {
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
    else if (';|&\n()'.includes(c)) finish();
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
  finish();
  if (quote || !command.trim()) note('elevated', 'Incomplete command');
  return result;
}
