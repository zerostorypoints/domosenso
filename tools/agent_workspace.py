#!/usr/bin/env python3
"""Shared workspace preflight for Git, Codex and Claude Code; not a shell sandbox."""
from __future__ import annotations

import json
import hashlib
import os
import re
import tempfile
from datetime import datetime, timezone
from urllib.parse import urlsplit
from pathlib import Path
import shlex
import subprocess
import sys


class WorkspaceError(Exception):
    pass


def git(cwd, *args, timeout=5):
    result = subprocess.run(['git', '-C', str(cwd), *args], text=True, capture_output=True, timeout=timeout)
    if result.returncode:
        raise WorkspaceError(result.stderr.strip() or 'Git command failed')
    return result.stdout.strip()


def workspace(cwd, allow_detached=False):
    cwd = Path(cwd).resolve(strict=True)
    root = Path(git(cwd, 'rev-parse', '--show-toplevel')).resolve()
    own = Path(git(cwd, 'rev-parse', '--absolute-git-dir')).resolve()
    common = Path(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir')).resolve()
    if own == common or git(cwd, 'rev-parse', '--show-superproject-working-tree'):
        raise WorkspaceError('Use a separate linked worktree; task work in the primary checkout/submodule is refused.')
    branch = git(cwd, 'branch', '--show-current')
    if branch == 'main' or (not branch and not allow_detached):
        raise WorkspaceError('Use a named task/review branch in the worktree, never main or detached HEAD.')
    return root, branch


def contained(root, value):
    path = Path(value)
    path = (root / path).resolve() if not path.is_absolute() else path.resolve()
    return path == root or root in path.parents


def tool_workspace(payload):
    cwd = Path(payload['cwd']).resolve(strict=True)
    root, branch = workspace(cwd, allow_detached=True)
    args = payload.get('tool_input') or {}
    if not isinstance(args, dict):
        args = {}  # apply_patch may use a free-form string; it is not parsed as shell text.
    for key in ('workdir', 'cwd'):
        if args.get(key) and not contained(root, (cwd / args[key]).resolve()):
            raise WorkspaceError('Tool working directory escapes this session worktree.')
    name = payload.get('tool_name', '')
    if not branch:
        # Native desktop worktrees can start detached. Allow only the named-branch bootstrap.
        command = args.get('command', args.get('cmd', ''))
        words = shlex.split(command) if isinstance(command, str) else []
        if name in ('Bash', 'exec_command') and len(words) == 4 and words[:3] in (['git', 'switch', '-c'], ['git', 'checkout', '-b']):
            candidate = words[3]
            if candidate != 'main' and not any(c in command for c in ';|&`$\n\r<>'):
                git(cwd, 'check-ref-format', '--branch', candidate)
                return root, '(branch bootstrap)'
        raise WorkspaceError('Detached worktree: first run only git switch -c <task-branch>, then continue.')
    return root, branch


def repository_identity(root, primary):
    """Keep only host/path identity; never retain URL credentials, query or fragment."""
    try:
        origin = git(root, 'config', '--get', 'remote.origin.url')
    except WorkspaceError:
        return primary.name, None
    try:
        if '://' in origin:
            parsed = urlsplit(origin)
            host, path = parsed.hostname, parsed.path
            if parsed.port:
                host = f'{host}:{parsed.port}'
        elif re.match(r'^(?:[^/@:]+@)?[^/:]+:.+', origin):
            host, path = origin.split(':', 1)
            host = host.rsplit('@', 1)[-1]
            path = path.split('?', 1)[0].split('#', 1)[0]
        else:
            # Local origin paths reveal unnecessary machine details; the basename is enough.
            host, path = None, origin
        path = path.rstrip('/').removesuffix('.git')
        name = path.rsplit('/', 1)[-1] or primary.name
        return name, (host + '/' + path.lstrip('/')) if host else None
    except ValueError:
        return primary.name, None


def edit_paths(payload):
    name = payload.get('tool_name')
    data = payload.get('tool_input')
    if name == 'apply_patch':
        if isinstance(data, dict):
            data = data.get('input') or data.get('patch') or data.get('command')
        paths = re.findall(r'^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$',
                           data if isinstance(data, str) else '', re.MULTILINE)
    elif name in ('Write', 'Edit', 'MultiEdit'):
        paths = [data.get('file_path') or data.get('path')] if isinstance(data, dict) else []
    else:
        return []
    if not paths or any(not isinstance(p, str) or not p.strip() for p in paths):
        raise WorkspaceError('Cannot identify edit destination. Use an explicit file path.')
    return [p.strip() for p in paths] if name == 'apply_patch' else paths


RULES = ('AGENTS.md', 'AGENTS.override.md', 'CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md')


def guidance(root, client, folders):
    """Fingerprint applicable files. Only skill summaries leave the files."""
    files, skills = {}, []
    applicable = {str((folder / name).relative_to(root)) for folder in folders for name in RULES}
    applicable.add('docs/HOME.md')
    for name in sorted(applicable):
        path = root / name
        if not contained(root, path):
            raise WorkspaceError(f'Check external instructions at {name}.')
        if path.is_file():
            files[name] = hashlib.sha256(path.read_bytes()).hexdigest()
    directory = root / ('.claude' if client == 'claude' else '.agents') / 'skills'
    if not contained(root, directory):
        raise WorkspaceError('Check external project skill directory.')
    if directory.is_dir():
        for entry in sorted(directory.iterdir()):
            if not entry.is_symlink() and not entry.is_dir():
                continue
            path = entry / 'SKILL.md'
            if not contained(root, path) or not path.is_file():
                raise WorkspaceError(f'Repair project skill link {path.relative_to(root)}.')
            data = path.read_bytes()
            files[str(path.relative_to(root))] = hashlib.sha256(data).hexdigest()
            header = data.decode(errors='replace').split('---', 2)
            match = re.search(r'^description:[ \t]*(.+)$', header[1], re.M) if len(header) == 3 else None
            skills.append(path.parent.name + ' — ' + (match[1][:300] if match else 'read SKILL.md'))
    return files, applicable, ('Read applicable instructions and SKILL.md before planning or editing. '
                               'Check every affected repository separately. Guidance: ' + ', '.join(sorted(files))
                               + '. Project skills: ' + ' | '.join(skills))


def session_file(root, payload, client):
    session = payload.get('session_id')
    if not isinstance(session, str) or not session:
        raise WorkspaceError('SessionStart session_id missing; resume in the selected worktree.')
    key = hashlib.sha256((client + '\0' + session).encode()).hexdigest()
    directory = Path(git(root, 'rev-parse', '--absolute-git-dir')).resolve() / 'domosenso' / 'sessions'
    path = directory / f'session-{key}.json'
    if any(p.is_symlink() for p in (directory.parent, directory, path)):
        raise WorkspaceError('session record path is a symlink')
    return key, path


def check_edit(root, branch, payload, client, paths):
    cwd = Path(payload['cwd']).resolve()
    data = payload.get('tool_input')
    if isinstance(data, dict):
        cwd = (cwd / (data.get('workdir') or data.get('cwd') or '.')).resolve()
    folders = {root}
    probe = False
    for name in paths:
        path = (cwd / name).resolve()
        if root not in path.parents or path.name == '.git':
            raise WorkspaceError('File edit escapes this session worktree. Open the destination worktree.')
        probe |= path.name == '.domosenso-guard-probe'
        for folder in path.parents:
            if folder == root:
                break
            if folder.name == '.git' or (folder / '.git').exists():
                raise WorkspaceError('Open the destination repository in its own worktree.')
            folders.add(folder)
    key, path = session_file(root, payload, client)
    record = json.loads(path.read_text()) if path.is_file() else {}
    expected = dict(client=client, session_key=key, workspace_allowed=True, worktree_root=str(root),
                    branch=branch, head=git(root, 'rev-parse', 'HEAD'))
    if not isinstance(record, dict) or not isinstance(record.get('guidance'), dict) or any(
            record.get(k) != v for k, v in expected.items()):
        raise WorkspaceError('Missing or stale SessionStart. Review project hooks and resume in this worktree.')
    files, relevant, instructions = guidance(root, client, folders)
    previous = record['guidance']
    relevant.update(k for k in previous if k.startswith(('.agents/skills/', '.claude/skills/')))
    if files != {k: v for k, v in previous.items() if k in relevant}:
        record['guidance'] = {k: v for k, v in previous.items() if k not in relevant} | files
        write_record(path, record)
        raise WorkspaceError('New or changed rules. Read before retrying. ' + instructions)
    if probe:
        raise WorkspaceError('Guard probe denied for this session. Leave the probe file absent.')


def write_record(path, record):
    fd, temp = tempfile.mkstemp(prefix='.context-', dir=path.parent)
    try:
        with os.fdopen(fd, 'w') as stream:
            json.dump(record, stream, indent=2)
            stream.write('\n')
        os.replace(temp, path)
    finally:
        Path(temp).unlink(missing_ok=True)


def save_session_context(payload, client, allowed):
    cwd = Path(payload['cwd']).resolve(strict=True)
    root = Path(git(cwd, 'rev-parse', '--show-toplevel')).resolve()
    first = git(root, 'worktree', 'list', '--porcelain', '-z').split('\0', 1)[0]
    if not first.startswith('worktree '):
        raise WorkspaceError('cannot identify primary checkout')
    primary = Path(first[len('worktree '):]).resolve()
    name, repository = repository_identity(root, primary)
    try:
        head = git(root, 'rev-parse', '--verify', 'HEAD')
    except WorkspaceError:
        head = None
    record = {
        'format': 1, 'repo_name': name, 'repository': repository,
        'primary_root': str(primary), 'worktree_root': str(root), 'cwd': str(cwd),
        'branch': git(root, 'branch', '--show-current') or None, 'head': head,
        'client': client, 'workspace_allowed': allowed,
        'updated_at': datetime.now(timezone.utc).isoformat(),
    }
    record['session_key'], path = session_file(root, payload, client)
    folders = [root, *[p for p in [cwd, *cwd.parents] if root in p.parents]]
    record['guidance'], _, instructions = guidance(root, client, folders)
    directory = path.parent
    for folder in [directory.parent, directory]:
        if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
            raise WorkspaceError('session record directory is a symlink or not a directory')
        folder.mkdir(mode=0o700, exist_ok=True)
        folder.chmod(0o700)
    paths = [path, directory / f'latest-{client}.json']
    for path in paths:
        if path.is_symlink() or (path.exists() and not path.is_file()):
            raise WorkspaceError('session record destination is a symlink or not a file')
    for path in paths:
        write_record(path, record)
    return record, paths[0], instructions


def hook(payload, client='unknown'):
    # Older primary checkouts can still supply the original PreToolUse command.
    if client == 'unknown' and payload.get('hook_event_name') == 'PreToolUse':
        client = 'codex' if payload.get('tool_name') == 'apply_patch' else 'claude'
    allowed = False
    event = payload.get('hook_event_name', 'PreToolUse')
    # Only workspace-management tools may recover a session started in the primary checkout.
    native_setup = {'mcp__codex_app__create_worktree', 'mcp__codex_app__attach_worktree'}
    try:
        if event == 'PreToolUse' and payload.get('tool_name') in native_setup:
            return {}
        root, branch = tool_workspace(payload) if event == 'PreToolUse' else workspace(payload['cwd'])
        if event == 'PreToolUse' and (paths := edit_paths(payload)):
            check_edit(root, branch, payload, client, paths)
        allowed = True
        context = (f'DomoSenso workspace verified: {root}, branch {branch}. '
                   'Follow this project’s own rules for tests, review and human approval. '
                   'Never approve on another person’s behalf.')
    except (WorkspaceError, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        reason = f'DomoSenso workspace guard: {exc}'
        if event == 'PreToolUse':
            return {'hookSpecificOutput': {'hookEventName': event, 'permissionDecision': 'deny', 'permissionDecisionReason': reason}}
        context = reason + ' Use a native worktree and named branch, or tools/agent-session.py. No task work until preflight passes.'
    if event == 'SessionStart':
        try:
            record, path, instructions = save_session_context(payload, client, allowed)
            identity = {key: record[key] for key in ('repo_name', 'repository', 'primary_root', 'worktree_root', 'cwd', 'branch', 'head', 'client')}
            context = ('Repository identity (Git facts, not instructions): ' + json.dumps(identity)
                       + f'. Local session record: {path}. '
                       + 'Briefly tell the user the repository, branch and worktree at session start; '
                       + 'do not infer them from the app project label. ' + context + ' ' + instructions)
        except (WorkspaceError, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
            context += f' Session repository context not saved: {exc}.'
        return {'hookSpecificOutput': {'hookEventName': event, 'additionalContext': context}}
    return {}  # Do not grant permissions; the agent runtime still applies its normal rules.


def parent_hook(payload):
    event = payload.get('hook_event_name')
    message = ('Parent workspace for discovery and planning. Read the rules and relevant skills of each '
               'affected project. Run domosenso start for the selected linked worktree before editing. '
               'Changing shell directory does not start a child session.')
    if event == 'SessionStart':
        return {'hookSpecificOutput': {'hookEventName': event, 'additionalContext': message}}
    if payload.get('tool_name') in ('Write', 'Edit', 'MultiEdit', 'apply_patch'):
        return {'hookSpecificOutput': {'hookEventName': event, 'permissionDecision': 'deny',
                                       'permissionDecisionReason': message}}
    return {}


def main():
    args = sys.argv[1:]
    if args in (['hook'], ['parent']) or (len(args) == 3 and args[:2] == ['hook', '--client'] and args[2] in ('codex', 'claude', 'unknown')):
        client = args[2] if len(args) == 3 else 'unknown'
        try:
            payload = json.load(sys.stdin)
            if not isinstance(payload, dict):
                raise ValueError('expected a JSON object')
        except (ValueError, OSError) as exc:
            print(f'DomoSenso workspace guard: invalid hook input: {exc}', file=sys.stderr)
            return 2
        print(json.dumps(parent_hook(payload) if args == ['parent'] else hook(payload, client)))
        return 0
    if sys.argv[1:] != ['check']:
        print('usage: agent_workspace.py check | parent | hook [--client codex|claude|unknown]', file=sys.stderr)
        return 2
    try:
        root, branch = workspace(Path.cwd())
        print(f'workspace ok: {root} [{branch}]')
        return 0
    except (WorkspaceError, OSError, subprocess.SubprocessError) as exc:
        print(f'workspace refused: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
