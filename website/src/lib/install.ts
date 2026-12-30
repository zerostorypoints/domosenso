// One source for how to start, shared by get-started, the markdown pages and llms.txt.
// installCommands must equal README.md "Start in 10 minutes" (install.test.ts).
export const installCommands='git clone https://github.com/zerostorypoints/domosenso.git\ncd domosenso\nuv sync\nuv run domosenso start';
export const hookReview='Choose Codex or Claude Code when prompted. No hook setup is required to start. Your agent reads the project rules and chooses a skill for your task. Existing hooks keep their settings.';
export const optionalHooks='For optional checks before edits, review SessionStart and PreToolUse. In Codex for Mac, open Settings → Hooks → From Projects. In Codex CLI or Claude Code, use /hooks. Approve only commands you trust.';
export const starterPrompt='Use the onboard-home skill. Check for an existing home project first. Ask what I want to do, inspect my available setup and preserve local changes. If this is a new home, prepare a separate private project. Stop at the deployment plan so I can review it before any live changes.';
export const noHomeAssistant=[
 'No Home Assistant yet? The onboard-home skill can install Home Assistant Container with you from the home template\'s compose.yaml, then continue as above.',
 'This has been tried on a local container, not yet on a NAS. Synology DSM with Container Manager is the tested host; QNAP, Unraid or a mini PC with Docker take the same path and are not tested. For Home Assistant OS (HAOS), check the separate deployment guide and component support.',
];
// README "For AI agents", as sentences.
export const agentRules=[
 'Clone this catalog with its tags and run the onboard-home skill from that clone.',
 'Domosenso is not a package yet: every command runs as `uv run --project <catalog clone> domosenso …`.',
 'Find existing home declarations with `domosenso homes --root <workspace>`. Confirm the owner and backend.',
 'Only for a new project, use `domosenso init --onboard <profile>` in an empty private linked worktree outside the catalog.',
 'Inspect an existing HA copy before proposing changes. Never infer deployment authority from a backup.',
 'Never change the catalog in place: a contribution is a pull request from a fork.',
 'Stop at every question the skill asks the owner.',
];
