export const levels = ['safe', 'normal', 'elevated', 'confirm', 'high', 'critical'] as const;
export type Risk = typeof levels[number];
export const protectedPath = /(?:^|\/)(?:\.pi|\.git|\.ssh|\.agents|\.env(?:\..*)?|AGENTS\.md)(?:\/|$)/i;

// Only simple invocations of these programs pass without a prompt.
const inspect = new Set('ls pwd whoami uname which type echo printf cat head tail wc du df file stat realpath readlink basename dirname grep egrep fgrep cut tr diff cmp true false test sha256sum shasum sleep'.split(' '));
const packages = /^(npm|pnpm|yarn|bun|npx|bunx|pip[\d.]*|pipx|uv|poetry|cargo|gem|go|composer|pi)$/;
const system = /^(sudo|doas|su|chmod|chown|chgrp|launchctl|systemctl|shutdown|reboot|apt(-get)?|dpkg|brew|snap|yum|dnf|pacman|installer|softwareupdate)$/;

export function classify(program: string, args: string[]): [Risk, string] {
  const has = (pattern: RegExp) => args.some(a => pattern.test(a));
  if (/^(mkfs(\..*)?|newfs(_.*)?|wipefs|blkdiscard|fdisk)$/.test(program) ||
      (program === 'diskutil' && has(/^(erase|partition|zero|secureErase)/i)) ||
      (program === 'dd' && has(/^of=\/dev\/(?!null$)/))) return ['critical', 'Disk modification'];
  if (program === 'rm' && has(/^(-\w*[rR]|--recursive)/)) {
    if (has(/^(\/+|~|\$HOME|\$\{HOME\}|\/Users|\/home|\/System|\/usr|\/etc)(\/|\/\*)?$/) || args.includes(process.env.HOME ?? '~')) return ['critical', 'Recursive removal of a system or home directory'];
    return ['high', 'Recursive deletion'];
  }
  if (/^(rm|rmdir|unlink|shred|trash|truncate)$/.test(program)) return ['high', 'File removal or truncation'];
  if (system.test(program) || /^(bash|sh|zsh|fish|dash|eval|source|exec|dd|diskutil)$/.test(program)) return ['high', 'System change, privilege elevation or shell execution'];
  // Explicit publication always needs a one-shot confirmation, even in YOLO.
  if (program === 'gh' && args[0] === 'pr' && args[1] === 'create') return ['confirm', 'Create a pull request'];
  if (program === 'git') {
    // Recognize inspection from a sibling checkout without relaxing other Git operations.
    let i = 0;
    while (args[i] === '-C' && args[i + 1] && !args[i + 1].startsWith('-')) i += 2;
    if (args[i] === '--no-optional-locks') i++;
    if (args[i] === 'worktree' && args[i + 1] === 'list' &&
        args.slice(i + 2).every(a => ['--porcelain', '-z', '-v', '--verbose'].includes(a))) return ['safe', 'Git inspection'];
    if (args[0] === 'branch' && args.length === 2 && args[1] === '--show-current') return ['safe', 'Git inspection'];
    if (args[0] === 'branch' && has(/^(-d|--delete)$/)) return ['high', 'Branch deletion'];
    const op = args[0] === '--no-optional-locks' ? args[1] : args[0];
    if (op === 'push' && args.slice(args.indexOf(op) + 1).every(a =>
      a === '-u' || a === '--set-upstream' || /^[a-zA-Z0-9_][a-zA-Z0-9_.\/-]*$/.test(a))) return ['confirm', 'Push Git changes'];
    if (/^(reset|clean|restore|checkout|rebase|push|rm)$/.test(op) || has(/^(-D|--force.*)$/)) return ['high', 'May discard or publish Git changes'];
    if (/^(status|diff|log|show|rev-parse|ls-files|grep|blame)$/.test(args[i]) && !has(/^--(output|ext-diff|exec-path|config-env)/)) return ['safe', 'Git inspection'];
    if (/^(add|commit)$/.test(op)) return ['normal', 'Local Git changes'];
  }
  if (packages.test(program)) {
    if (args.length === 1 && ['--help', '-h', '--version'].includes(args[0])) return ['safe', 'Tool information'];
    if (program === 'pi') {
      if (has(/^(install|remove|uninstall|update|upgrade)$/)) return ['high', 'Pi package or installation change'];
      return ['elevated', 'Pi command effects not verified'];
    }
    if (has(/^(-g|--global|global|--location=global|--prefix)(=|$)/) || ['gem','pipx'].includes(program) || (['cargo','go'].includes(program) && args.includes('install'))) return ['high', 'Global package or tool change'];
    if (has(/^(install|i|ci|add|remove|uninstall|update|upgrade|publish)$/)) return ['elevated', 'Package change'];
    if (['npx','bunx'].includes(program)) return ['elevated', 'Third-party code execution'];
    if (/^(test|t|build|check|lint|list|ls|--version)$/.test(args[0]) || (args[0] === 'run' && /^(build|test|lint|check|typecheck)$/.test(args[1]))) return ['normal', 'Project task'];
    return ['elevated', 'Package operation or third-party code execution'];
  }
  if (/^(node|python3?|tsc)$/.test(program) && args.length === 1 && args[0] === '--version') return ['safe', 'Version check'];
  if (/^(pytest|tsc)$/.test(program) || (program === 'node' && args[0] === '--test') || (/^python3?$/.test(program) && args[0] === '-m' && ['pytest','unittest'].includes(args[1]))) return ['normal', 'Project checks'];
  if (program === 'find' && has(/^-(exec|ok|delete|fprint|fprintf|fls)/)) return ['high', 'Find action can change files or execute commands'];
  if (program === 'file' && has(/^(-C|--compile)/)) return ['elevated', 'Compiles a magic database'];
  if (inspect.has(program) || program === 'find' || (program === 'rg' && !has(/^--(pre|hostname-bin)/)) || (program === 'sort' && !has(/^(-o|--output|--compress-program)/))) return ['safe', 'Inspection'];
  return ['elevated', 'Command effects not verified'];
}
