"""Classic Ramka composes HA timer controls without changing settings defaults."""
from pathlib import Path
import yaml
from domosenso_render import render_component
ROOT=Path(__file__).resolve().parents[1]

def render(tmp_path, timers):
    inputs=yaml.safe_load((ROOT/'examples/demo-home/inputs/ramka.yaml').read_text())
    inputs['timers']=timers
    render_component(ROOT/'components/ramka',inputs,tmp_path,['en'])
    return yaml.safe_load((tmp_path/'dashboard.en.yaml').read_text())

def walk(x):
    if isinstance(x,dict):
        yield x
        for v in x.values():yield from walk(v)
    elif isinstance(x,list):
        for v in x:yield from walk(v)

def test_timer_mapping_composes_tile_and_badge(tmp_path):
    # SPEC-073: an arrow-set tile instead of core more-info (hh:mm:ss typed), and one badge.
    data=render(tmp_path,[{'entity':'timer.demo_cooking','label':'Cooking'}])
    assert not [x for x in walk(data) if x.get('type')=='tile' and x.get('entity')=='timer.demo_cooking']
    tiles=[x for x in walk(data) if x.get('type')=='custom:timer-tile-card']
    assert len(tiles)==1 and tiles[0]['entity']=='timer.demo_cooking' and tiles[0]['name']=='Cooking'
    badges=[x for x in walk(data) if x.get('type')=='custom:timer-status-card']
    assert len(badges)==1 and badges[0]['timers'][0]['entity']=='timer.demo_cooking'
    prefix=yaml.safe_load((ROOT/'examples/demo-home/inputs/ramka.yaml').read_text())['prefix']
    assert badges[0]['mode_entity']==f'input_select.{prefix}_mode'
    assert badges[0]['show']==f'script.{prefix}_show_controls'

def test_timer_headings_are_translated(tmp_path):
    inputs=yaml.safe_load((ROOT/'examples/demo-home/inputs/ramka.yaml').read_text());inputs['timers']=[{'entity':'timer.demo','label':'Demo'}]
    render_component(ROOT/'components/ramka',inputs,tmp_path,['pl','de'])
    assert 'Minutniki' in (tmp_path/'dashboard.pl.yaml').read_text()
    assert 'Timer' in (tmp_path/'dashboard.de.yaml').read_text()

def test_tiles_layout_puts_the_timer_in_the_home_group(tmp_path):
    inputs=yaml.safe_load((ROOT/'examples/demo-home/inputs/ramka.yaml').read_text())
    inputs['timers']=[{'entity':'timer.demo_cooking','label':'Cooking'}];inputs['controls_layout']='tiles'
    render_component(ROOT/'components/ramka',inputs,tmp_path,['en'])
    data=yaml.safe_load((tmp_path/'dashboard.en.yaml').read_text())
    tiles=[x for x in walk(data) if x.get('type')=='custom:timer-tile-card']
    assert len(tiles)==1 and tiles[0]['grid_options']=={'columns':6,'rows':3}
    assert not [x for x in walk(data) if x.get('type')=='tile' and x.get('entity')=='timer.demo_cooking']

def test_no_timer_mapping_leaves_existing_controls(tmp_path):
    data=render(tmp_path,[])
    assert not [x for x in walk(data) if x.get('type')=='custom:timer-status-card']
