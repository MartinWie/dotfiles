# Dotfiles

Manual configuration for Pi on macOS and Linux, plus a Mac terminal setup. No installer or hosted workflows. Use a trusted checkout and review differences before copying files. Keep backups outside the checkout and **outside extension discovery directories**.

## Pi (both platforms)

Install Pi separately using its official instructions. This configuration was tested with Pi 1.10.0. Use Node 22.18+ or 24.6+ for the offline tests, plus Git and ripgrep. Check `pi --version` and `node --version` first.

Run the following from the repository root. `cp -i` prompts before replacing existing files. If upgrading, first back up the files you intend to change and move `claude-footer.ts` and `auto-compact-400k.ts` out of the active extensions directory. Never load old and new copies together.

```sh
p="$HOME/.pi/agent"
mkdir -p "$p/extensions/permission-guard" "$p/prompts" "$p/skills"
cp -i pi/AGENTS.md pi/keybindings.json "$p/"
cp -i pi/extensions/*.ts "$p/extensions/"
cp -i pi/extensions/permission-guard/*.ts "$p/extensions/permission-guard/"
cp -i pi/prompts/review.md "$p/prompts/"
cp -Ri pi/skills/review pi/skills/pixelmator "$p/skills/"
```

For a **new** settings file only: `cp -n pi/settings.template.json "$p/settings.json"`. Otherwise merge just the three template preferences manually. Never replace existing login, provider, device or session state. Run `/login openai-codex` separately on each host. Check `/model` for an included model. The fallback extension removes `OPENAI_API_KEY` from Pi's process environment, not the parent shell.

Restart Pi after updates. Verify the mode, thinking level and context display. Codex subscription usage and local reset times appear when the provider supplies them; `/plan-usage` shows diagnostics. The 200,000-token compaction hook waits for an idle, settled run and only applies to larger context windows. Native compaction may run sooner.

| Control | Behavior |
| --- | --- |
| Shift+Tab | Cycle Auto → Plan → Ask → YOLO → Auto. Works during runs while the editor has focus. Answer or dismiss any open permission dialog first. Mode changes apply to subsequent tool calls. Your last selection is saved in your private Pi profile (`~/.pi/agent/permission-mode` by default). Keep the profile writable only by you. New, resumed, forked and reloaded interactive sessions read it. Already-running sessions keep their own mode until switched or reloaded. |
| Auto | Allow routine tasks, prompt on uncertain or high-risk actions, block critical ones. |
| Plan | Only the read, list, find and grep inspection tools. |
| Ask | Prompt for changes and project tasks. |
| YOLO | Enter with Shift+Tab from Ask, or `/yolo` from idle Auto. Elevated Bash, including unknown commands, runs without prompting. As in Auto, publishing (`git push`, `gh pr create`) and high-risk commands require confirmation. Critical risks remain blocked. A single raw Enter sent to a literal Corral child ID is elevated in either flag order; check the current prompt first, since the keystroke is not bound to a specific prompt. Edits and writes to ordinary files under `/tmp/` (including macOS `/private/tmp/`) skip the outside-project prompt. Protected paths, links, traversal, other owners’ files and group/world-writable destinations still require review. Other tools retain Auto rules. Toggle off with `/yolo` or Shift+Tab. YOLO also applies to new interactive sessions in this profile until you switch modes. Noninteractive runs do not load this preference. No Corral integration is needed. |
| Alt+T | Cycle thinking level on supported models. |
| `/review` | Run the evidence-based review workflow. |

**YOLO is not a sandbox.** The classifier is heuristic. File checks happen before the tool opens a path; prefer a private temporary directory to avoid races in shared locations. Unrecognized commands, project package installs and shell writes can run without approval. Use Auto unless you trust the entire task and environment.

### Background scripts (no Corral required)

Ask Pi to run a finite local command in the background, for example “Run the test suite in the background while we review the docs.” `background_bash` returns a job ID immediately. Continue chatting or let Pi wait. Completions arrive together after the current turn, not as steering messages. Only job IDs and status are sent automatically. Pi can read the last 16 KiB of combined output per job with `background_result`. After a cancelled or failed turn, notices are displayed without starting another provider request.

While scripts run, a separate animated indicator above the editor shows their names, for example `⠹ Background: build.sh · npm test`. Supply a short `name` for complex commands. Use `/jobs` to list jobs and `/jobs cancel ID` to stop one. Up to eight jobs can run or await delivery; the session retains up to 24 jobs. Timeout: one hour by default and at most. Use foreground scripts, not daemons. Reloading, switching sessions, navigating the session tree or quitting cancels outstanding jobs. The tool requires interactive Pi and active Bash. The permission guard applies the same command rules as for foreground Bash. Configure it by copying the entire `permission-guard` folder as above.

Pi needs no orchestrator. Independent review can use any authorized delegation tool; without one, report the missing independence. Optional Corral users: the app supplies both watch tools in `corral.ts` and its own skill. Move the old `corral-watch.ts` outside extension discovery, update the Pi hook and skill in Corral, then reload Pi. With older hooks use the CLI for existing children.

### Checks and updates

```sh
node --test pi/extensions/permission-guard/evaluator.test.ts tests/extensions.test.mjs
node scripts/check-parity.mjs
```

The tests use synthetic events, not a provider account. Run the read-only parity check on each host from a clean Git checkout. It compares tracked Pi files against `~/.pi/agent` (or a directory argument), checks only template settings, and reports names, not values. Exit status 1 means differences. Copy only reviewed differences and restart. To roll back, restore the previous files from your backup, removing replacement extensions from discovery first.

The [Pixelmator skill](pi/skills/pixelmator/README.md) bundles its Swift CLI. Editing requires macOS, Xcode Command Line Tools and standalone Pixelmator Pro. No separate build or PATH setup is needed.

Never bulk-copy a live agent directory into Git. Only the review and pixelmator skills are shared. Keep personal skills, provider stores, credentials, device IDs, backups, histories, local environment files and binaries outside the repository. Review staged content and Git identity before publishing.

## Mac terminal (optional)

Use `Brewfile` as a package list. Install the desired items manually with Homebrew. The shell expects fzf, jenv and GnuPG. Use the Nerd Font with Ghostty. Review aliases and paths before copying:

```sh
cp -i zsh/.zshrc zsh/.zprofile zsh/.p10k.zsh "$HOME/"
mkdir -p "$HOME/.config/ghostty"
cp -i ghostty/config "$HOME/.config/ghostty/"
```

On first launch the Zsh configuration fetches Zinit and its plugins. If needed, run `p10k configure`. For local environment variables, create `~/.env.secrets` privately (mode `600`) using `zsh/.env.secrets.template` as a reference. Never put real values in the template.

## OpenCode (optional, separate from Pi)

Install OpenCode separately. Review its settings, agents and plugins before copying. From the repository root:

```sh
o="$HOME/.config/opencode"
mkdir -p "$o/agents" "$o/plugins"
cp -i opencode/*.json opencode/AGENTS.md "$o/"
cp -i opencode/agents/*.md "$o/agents/"
cp -i opencode/plugins/*.js "$o/plugins/"
```

If using the plugins, review `package.json` and install the dependencies manually in that configuration directory.
