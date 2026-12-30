"""SPEC-122. Local Git projects, real project hooks and stand-in client executables."""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest
from domosenso_cli.main import main
from test_agent_workspace import repo  # noqa: F401
from test_cli_onboarding import cli, fresh, git, setup  # noqa: F401


@pytest.fixture
def clients(tmp_path, monkeypatch):
    log = tmp_path / 'launched'
    for name in ('codex', 'claude'):
        binary = tmp_path / name
        binary.write_text('#!/bin/sh\nprintf "%s\\n" "$PWD" "$@" > "$TEST_LOG"\n')
        binary.chmod(0o755)
    monkeypatch.setenv('TEST_LOG', str(log))
    monkeypatch.setenv('PATH', str(tmp_path) + os.pathsep + os.environ['PATH'])
    return log


def start(monkeypatch, root, *answers, options=()):
    replies = iter(answers)
    monkeypatch.setattr('builtins.input', lambda _: next(replies))
    return main(['--home', str(root), 'start', *options])


@pytest.mark.parametrize('agent', ['codex', 'claude'])
def test_clean_catalog(repo, clients, monkeypatch, capsys, agent, tmp_path):
    primary, _ = repo
    root = tmp_path / 'clean'
    git(tmp_path, 'clone', str(primary), str(root))
    result = cli(capsys, '--home', root, 'start')
    assert result['kind'] == 'catalog' and result['clients'] == ['codex', 'claude']
    assert not clients.exists() and not (root / '.worktrees').exists()
    assert start(monkeypatch, root, 'yes', options=('--agent', agent)) == 0
    work, prompt = clients.read_text().splitlines()
    assert Path(work) == root / '.worktrees' / f'{agent}-home-setup'
    assert 'onboard-home' in prompt and 'existing' in prompt and 'domosenso context' in prompt
    assert subprocess.run(['git', 'config', '--local', '--get', 'core.hooksPath'], cwd=root).returncode == 1
    assert git(root, 'status', '--porcelain') == ''


def test_returning_home(fresh, clients, monkeypatch, capsys):
    setup(capsys, fresh)
    (fresh / 'AGENTS.md').write_text('SECRET owner instructions')
    custom = fresh / '.claude/settings.json'
    other = {'hooks': [{'type': 'command', 'command': 'echo custom'}]}
    custom.write_text(json.dumps({'theme': 'dark', 'hooks': {'SessionStart': [other]}}))
    info = cli(capsys, '--home', fresh, 'start', '--setup-hooks')
    assert info['kind'] == 'home' and info['id'] == 'example'
    assert info['session'] == info['guard'] == 'unverified'
    assert not clients.exists() and not (fresh / '.codex').exists()
    assert start(monkeypatch, fresh, 'yes', options=('--setup-hooks',)) == 0
    before = custom.read_bytes()
    assert start(monkeypatch, fresh, options=('--setup-hooks',)) == 0
    assert before == custom.read_bytes()
    data = json.loads(before)
    assert data['theme'] == 'dark' and data['hooks']['SessionStart'][0] == other
    assert len(data['hooks']['SessionStart']) == 2
    assert start(monkeypatch, fresh, '2') == 0
    work, prompt = clients.read_text().splitlines()
    assert Path(work) == fresh and 'docs/HOME.md' in prompt
    assert (fresh / 'AGENTS.md').read_text() == 'SECRET owner instructions'
    assert 'SECRET' not in prompt
    startup = invoke(fresh, data, 'SessionStart')['additionalContext']
    key = startup.split('context --session ')[1].split()[0]
    assert invoke(fresh, data, 'PreToolUse')['permissionDecision'] == 'deny'
    assert main(['--home', str(fresh), 'context', '--task', 'notes', '--no-skill',
                 '--reason', 'Owner notes', '--session', key]) == 0
    assert 'SECRET owner instructions' in capsys.readouterr().out
    assert not invoke(fresh, data, 'PreToolUse')


def invoke(root, settings, event):
    command = settings['hooks'][event][-1]['hooks'][0]['command']
    payload = dict(cwd=str(root), session_id='fixture', hook_event_name=event,
                   tool_name='Write', tool_input={'file_path': 'file'})
    result = subprocess.run(command, cwd=root, shell=True, text=True, capture_output=True,
                            input=json.dumps(payload), check=True)
    return json.loads(result.stdout).get('hookSpecificOutput', {})


def test_parent_and_duplicates(fresh, tmp_path, clients, monkeypatch, capsys):
    setup(capsys, fresh)
    git(fresh, 'add', '.')
    git(fresh, 'commit', '-m', 'home')
    second = tmp_path / 'other'
    git(fresh, 'worktree', 'add', '-b', 'another', str(second))
    report = cli(capsys, '--home', tmp_path, 'start', fail=True)
    assert report['kind'] == 'parent'
    assert [row['status'] for row in report['projects'] if row.get('id')] == ['duplicate'] * 2
    assert not clients.exists()
    (second / 'domosenso.yaml').write_text((second / 'domosenso.yaml').read_text().replace('example', 'second'))
    assert start(monkeypatch, tmp_path, 'yes', options=('--setup-hooks',)) == 0
    settings = json.loads((tmp_path / '.codex/hooks.json').read_text())
    assert 'planning' in invoke(tmp_path, settings, 'SessionStart')['additionalContext']
    assert invoke(second, settings, 'PreToolUse')['permissionDecision'] == 'deny'
    assert start(monkeypatch, tmp_path, '2', 'no', options=('--agent', 'codex')) == 0
    assert Path(clients.read_text().splitlines()[0]) == second
    assert not (fresh / '.codex').exists()


@pytest.mark.parametrize('conflict', ['{"disableAllHooks":true}', '{"hooks":{"PreToolUse":{}}}', 'bad'])
def test_conflict_detected_before_writes(fresh, clients, capsys, monkeypatch, conflict):
    setup(capsys, fresh)
    target = fresh / '.claude/settings.json'
    target.write_text(conflict)
    assert start(monkeypatch, fresh, 'yes', options=('--setup-hooks',)) == 1
    assert target.read_text() == conflict
    assert not (fresh / '.codex').exists() and not (fresh / '.ai/agent_workspace.py').exists()


def test_no_client(fresh, monkeypatch, capsys):
    setup(capsys, fresh)
    monkeypatch.setattr(shutil, 'which', lambda _: None)
    report = cli(capsys, '--home', fresh, 'start', fail=True)
    assert 'install' in report['reason'].lower() and report['clients'] == []


def test_primary_home_proposes_new_worktree(fresh, tmp_path, clients, monkeypatch, capsys):
    setup(capsys, fresh)
    git(fresh, 'add', '.')
    git(fresh, 'commit', '-m', 'home')
    primary = tmp_path / 'primary'
    git(primary, 'merge', '--ff-only', 'task/setup')
    assert start(monkeypatch, primary, 'yes', options=('--agent', 'codex')) == 0
    work = Path(clients.read_text().splitlines()[0])
    assert work.parent == primary.parent and work != primary
    assert (work / 'domosenso.lock').read_bytes() == (primary / 'domosenso.lock').read_bytes()
    assert git(primary, 'status', '--porcelain') == ''
    assert not (work / '.codex/config.toml').exists()
    assert not (work / '.ai/agent_workspace.py').exists()
    assert 'domosenso context' in clients.read_text()
    capsys.readouterr()
    assert not cli(capsys, '--home', work, 'start')['hook_files']['codex']


def test_custom_guard_or_disabled_hooks(fresh, clients, monkeypatch, capsys):
    setup(capsys, fresh)
    config = fresh / '.codex/config.toml'
    config.parent.mkdir()
    config.write_text('[features]\nhooks = false\n')
    assert start(monkeypatch, fresh, options=('--agent', 'codex')) == 0
    assert 'domosenso context' in clients.read_text()
    assert start(monkeypatch, fresh, 'yes', options=('--setup-hooks',)) == 1
    assert config.read_text().endswith('false\n')
    assert not (fresh / '.claude/settings.json').exists()
    config.unlink()
    script = fresh / '.ai/agent_workspace.py'
    script.write_text('custom')
    assert start(monkeypatch, fresh, 'yes', options=('--setup-hooks',)) == 1
    assert script.read_text() == 'custom'


def test_broken_link_and_incomplete_home(fresh, clients, capsys):
    setup(capsys, fresh)
    (fresh / '.claude/skills/broken').symlink_to('missing')
    assert 'skill' in cli(capsys, '--home', fresh, 'start', fail=True)['reason']
    (fresh / 'domosenso.lock').unlink()
    assert 'lock' in cli(capsys, '--home', fresh, 'start', fail=True)['reason']
    assert not clients.exists()


def test_relocated_parent_requires_review_and_preserves_settings(tmp_path, clients, monkeypatch, capsys):
    parent = tmp_path / 'projects'
    (parent / 'sample/.git').mkdir(parents=True)
    config = parent / '.codex/config.toml'
    config.parent.mkdir()
    original = '# Keep this comment\n[other]\nvalue = 1\n'
    config.write_text(original)
    assert start(monkeypatch, parent, 'yes', options=('--setup-hooks',)) == 0
    assert config.read_text().startswith(original)
    moved = parent.rename(tmp_path / 'renamed')
    before = (moved / '.codex/hooks.json').read_bytes()
    capsys.readouterr()
    assert 'review' in cli(capsys, '--home', moved, 'start', fail=True)['reason']
    assert (moved / '.codex/hooks.json').read_bytes() == before
    assert not clients.exists()


def test_parent_cannot_install_in_user_config(tmp_path, clients, monkeypatch):
    (tmp_path / 'project/.git').mkdir(parents=True)
    monkeypatch.setenv('HOME', str(tmp_path))
    assert start(monkeypatch, tmp_path, 'yes', options=('--setup-hooks',)) == 1
    assert not any((tmp_path / d).exists() for d in ('.codex', '.claude', '.ai'))


def test_single_candidate_needs_selection_before_git(tmp_path, clients, monkeypatch):
    from domosenso_cli import start as command

    (tmp_path / 'only/.git').mkdir(parents=True)
    monkeypatch.setattr(command, 'git', lambda *args: pytest.fail('unselected project'))
    assert start(monkeypatch, tmp_path, 'no', options=('--agent', 'codex')) == 1
    assert not clients.exists()


def test_decline_before_status(repo, clients, monkeypatch):
    from domosenso_cli import start as command

    primary, _ = repo
    original = command.git
    commands = []

    def trace(path, *args, **kwargs):
        commands.append(args[0])
        return original(path, *args, **kwargs)

    monkeypatch.setattr(command, 'git', trace)
    assert start(monkeypatch, primary, 'no', options=('--agent', 'claude')) == 1
    assert 'status' not in commands and not clients.exists()


def test_concurrent_settings_change_aborts_all_writes(fresh, clients, capsys, monkeypatch):
    setup(capsys, fresh)
    settings = fresh / '.claude/settings.json'

    def change_during_prompt(_):
        settings.write_text('{"theme":"custom"}')
        return 'yes'

    monkeypatch.setattr('builtins.input', change_during_prompt)
    assert main(['--home', str(fresh), 'start', '--setup-hooks']) == 1
    assert settings.read_text() == '{"theme":"custom"}'
    assert not (fresh / '.codex').exists() and not (fresh / '.ai/agent_workspace.py').exists()


def test_global_client_folder_linked_to_project(tmp_path, clients, monkeypatch):
    home = tmp_path / 'user'
    home.mkdir()
    parent = tmp_path / 'workspace'
    (parent / 'project/.git').mkdir(parents=True)
    (parent / '.claude').mkdir()
    (home / '.claude').symlink_to(parent / '.claude')
    monkeypatch.setenv('HOME', str(home))
    assert start(monkeypatch, parent, 'yes', options=('--setup-hooks',)) == 1
    assert not (home / '.claude/settings.json').exists()
    assert not (parent / '.codex').exists()


def test_deleted_partial_hook_is_not_restored_after_prompt(fresh, clients, capsys, monkeypatch):
    setup(capsys, fresh)
    assert start(monkeypatch, fresh, 'yes', options=('--setup-hooks',)) == 0
    settings = fresh / '.claude/settings.json'
    data = json.loads(settings.read_text())
    del data['hooks']['PreToolUse']
    settings.write_text(json.dumps(data))

    def remove_during_prompt(_):
        settings.unlink()
        return 'yes'

    monkeypatch.setattr('builtins.input', remove_during_prompt)
    assert main(['--home', str(fresh), 'start', '--setup-hooks']) == 1
    assert not settings.exists()
