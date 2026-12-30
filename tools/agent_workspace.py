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
    if (root / 'tools/agent-session.py').is_file():
        applicable.update(('docs/AGENT_WORKFLOW.md', 'docs/CHECKS.md'))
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
    return key, session_path(root, key)


def session_path(root, key):
    if not re.fullmatch(r'[0-9a-f]{64}', key):
        raise WorkspaceError('Use the session key from this client’s SessionStart.')
    directory = Path(git(root, 'rev-parse', '--absolute-git-dir')).resolve() / 'domosenso' / 'sessions'
    path = directory / f'session-{key}.json'
    if any(p.is_symlink() for p in (directory.parent, directory, path)):
        raise WorkspaceError('session record path is a symlink')
    return path


def current_session(root, branch, key, client=None):
    path = session_path(root, key)
    record = json.loads(path.read_text()) if path.is_file() else {}
    expected = dict(session_key=key, workspace_allowed=True, worktree_root=str(root),
                    branch=branch, head=git(root, 'rev-parse', 'HEAD'))
    if client:
        expected['client'] = client
    if not isinstance(record, dict) or not isinstance(record.get('guidance'), dict) or any(
            record.get(k) != v for k, v in expected.items()):
        raise WorkspaceError('Missing or stale SessionStart. Review project hooks and resume in this worktree.')
    return record


def context_path(root, record, create=False):
    # SessionStart owns the Git record. A sandboxed CLI may read it but cannot update it.
    if not re.fullmatch(r'[0-9a-f]{64}', record.get('session_key', '')):
        raise WorkspaceError('Invalid SessionStart key. Resume in the selected worktree.')
    directory = root / '.domosenso/agent-context'
    path = directory / (record['session_key'] + '.json')
    if any(p.is_symlink() for p in (directory.parent, directory, path)):
        raise WorkspaceError('Unsafe context path. Review .domosenso/agent-context.')
    if create:
        try:
            git(root, 'check-ignore', '--', str(path))
        except WorkspaceError as exc:
            raise WorkspaceError('Keep .domosenso/ ignored before preparing agent edits.') from exc
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    return path


def receipt(root, record):
    path = context_path(root, record)
    data = json.loads(path.read_text()) if path.is_file() else {}
    return data if isinstance(data, dict) else {}


def preparation(root, record):
    data = receipt(root, record)
    return data if data.get('startup') and data['startup'] == record.get('updated_at') else {}


def edit_scope(root, cwd, paths):
    folders, targets = {root}, set()
    for name in paths:
        path = (cwd / name).resolve()
        if root not in path.parents or (path / '.git').exists():
            raise WorkspaceError('File edit escapes this session worktree. Open the destination worktree.')
        # Match reserved and catalog paths even on case-insensitive worktrees.
        # Keep the actual spelling for reading files and nested rules.
        target = Path(str(path.relative_to(root)).casefold())
        if '.git' in target.parts:
            raise WorkspaceError('Open the destination repository in its own worktree.')
        if target.is_relative_to('.domosenso/agent-context'):
            raise WorkspaceError('Use domosenso context to prepare this task.')
        targets.add(target)
        for folder in path.parents:
            if folder == root:
                break
            if (folder / '.git').exists():
                raise WorkspaceError('Open the destination repository in its own worktree.')
            folders.add(folder)
    return folders, targets


def required_skills(root, targets):
    """Only enforce workflows identifiable from a destination without guessing intent."""
    required, new = set(), set()
    if (root / 'tools/agent-session.py').is_file():
        for target in targets:
            if target.parts[:2] == ('.ai', 'specs'):
                required.add('write-component-spec')
            elif target.parts[0] in (
                    'components', 'tools', 'schemas', 'tests', '.githooks', '.ai', '.github',
                    '.codex', '.claude', '.agents', 'branding', '.python-version', '.gitignore',
                    'devices', 'kinds', 'categories', 'website', 'quantities', 'packages',
                    'scenes', 'examples', 'pyproject.toml', 'uv.lock', 'package.json', 'package-lock.json'):
                required.add('check')
            if target.parts[0] == 'components' and len(target.parts) >= 3:
                component = target.parts[1]
                if not git(root, 'ls-tree', '--name-only', 'HEAD', '--', f':(literal)components/{component}/component.yaml'):
                    required.add('new-component')
                    new.add(component)
    return required, new


def check_spec(root, name, components, expected=None):
    path = root / name
    if (not name or path.parent != root / '.ai/specs' or not path.name.startswith('SPEC-')
            or path.suffix != '.md' or not contained(root, path) or path.is_symlink() or not path.is_file()):
        raise WorkspaceError('Provide an approved --spec .ai/specs/SPEC-....md for new-component.')
    data = path.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    text = data.decode()
    if expected is not None and digest != expected:
        raise WorkspaceError('Spec changed. Run domosenso context again.')
    if not re.search(r'^Status:\s*approved\b', text, re.I | re.M):
        raise WorkspaceError('A human must approve the spec before implementation.')
    declared = set(re.findall(r'^Component:[ \t]*([\w-]+)[ \t]*$', text, re.M))
    for component in components:
        if component not in declared:
            raise WorkspaceError(f'Approved spec must include a line: Component: {component}')
    return digest


def check_edit(root, branch, payload, client, paths):
    cwd = Path(payload['cwd']).resolve()
    data = payload.get('tool_input')
    if isinstance(data, dict):
        cwd = (cwd / (data.get('workdir') or data.get('cwd') or '.')).resolve()
    folders, targets = edit_scope(root, cwd, paths)
    key, _ = session_file(root, payload, client)
    record = current_session(root, branch, key, client)
    if any(p.name == '.domosenso-guard-probe' for p in targets):
        raise WorkspaceError('Guard probe denied for this session. Leave the probe file absent.')
    retry = f'Run domosenso context --session {key} --task ... with --path for the affected files.'
    prepared = preparation(root, record)
    if not isinstance(prepared.get('skills'), list) or not isinstance(prepared.get('guidance'), dict):
        raise WorkspaceError('Missing task context. ' + retry)
    files, relevant, _ = guidance(root, client, folders)
    previous = prepared['guidance']
    relevant.update(k for k in previous if k.startswith(('.agents/skills/', '.claude/skills/')))
    changed = sorted(k for k in relevant | files.keys() if previous.get(k) != files.get(k))
    if changed:
        raise WorkspaceError('New or changed rules: ' + ', '.join(changed) + '. ' + retry)
    required, components = required_skills(root, targets)
    missing = required.difference(prepared['skills'])
    if missing:
        raise WorkspaceError('Missing skills: ' + ', '.join(sorted(missing)) + '. ' + retry)
    if components:
        check_spec(root, prepared['spec'], components, prepared['spec_digest'])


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
    if allowed:
        instructions += (f" Before editing run domosenso context --session {record['session_key']} "
                         "--task TASK --skill NAME --reason WHY --path FILE. Repeat for changed guidance.")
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
               'affected project. Run domosenso start for the selected linked worktree and read domosenso context there. '
               'Changing shell directory does not start a child session.')
    if event == 'SessionStart':
        return {'hookSpecificOutput': {'hookEventName': event, 'additionalContext': message}}
    if payload.get('tool_name') in ('Write', 'Edit', 'MultiEdit', 'apply_patch'):
        return {'hookSpecificOutput': {'hookEventName': event, 'permissionDecision': 'deny',
                                       'permissionDecisionReason': message}}
    return {}


def commit_checks(root, branch):
    """A prepared task can require checks. No record can grant Git permission."""
    directory = Path(git(root, 'rev-parse', '--absolute-git-dir')) / 'domosenso/sessions'
    head = git(root, 'rev-parse', 'HEAD')
    for path in directory.glob('session-*.json'):
        if path.is_symlink() or directory.is_symlink() or directory.parent.is_symlink():
            raise WorkspaceError('Unsafe session record path.')
        record = json.loads(path.read_text())
        if record.get('worktree_root') != str(root):
            continue
        # Resume invalidates edit permission, but staged changes still need their checks.
        prepared = receipt(root, record)
        if prepared.get('head') == head and prepared.get('branch') == branch:
            if git(root, 'diff', '--name-only'):
                raise WorkspaceError('Reconcile unstaged changes before testing the index.')
            # Git exports repository variables into hooks. Tests use independent repositories.
            local = git(root, 'rev-parse', '--local-env-vars').splitlines()
            env = {k: v for k, v in os.environ.items() if k not in local}
            subprocess.run(['uv', 'run', '--frozen', 'python', 'tools/ci_scope.py', '--commit'],
                           cwd=root, env=env, check=True)
            break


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
    if args not in (['check'], ['pre-commit']):
        print('usage: agent_workspace.py check | pre-commit | parent | hook [--client codex|claude|unknown]', file=sys.stderr)
        return 2
    try:
        root, branch = workspace(Path.cwd())
        if args == ['pre-commit']:
            commit_checks(root, branch)
        print(f'workspace ok: {root} [{branch}]')
        return 0
    except (WorkspaceError, OSError, ValueError, subprocess.SubprocessError) as exc:
        print(f'workspace refused: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
