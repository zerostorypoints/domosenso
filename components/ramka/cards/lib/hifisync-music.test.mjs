import assert from 'node:assert/strict';
import test from 'node:test';
import { MusicPlaylist, musicIsShowing } from './hifisync-music.js';

const contextSnapshot = {
  system: {
    id: 'sample-system',
    components: [
      {id: 'speaker', label: 'Sample speaker', role: 'speaker', quantity: 2},
      {id: 'amp', label: 'Sample amplifier', role: 'amplifier', quantity: 1},
      {id: 'sub', label: 'Sample subwoofer', role: 'subwoofer', quantity: 1},
    ],
    rack: [['amp']],
  },
  room: {
    id: 'sample-room',
    placements: [
      {role: 'right', xM: 4, yM: 1, rotationDeg: 350},
      {role: 'left', xM: 1, yM: 1, rotationDeg: 10},
      {role: 'listening', xM: 3, yM: 4, rotationDeg: null},
    ],
  },
};

test('starts with the whole system, spends 3 seconds on each instance, and returns to Now Playing after Room', () => {
  const queue = new MusicPlaylist();
  queue.update(contextSnapshot, 100);
  assert.equal(queue.page, 'system');
  assert.equal(queue.focus, null);
  assert.equal(queue.deadline, 4100);
  const expected = [
    [4100, 'system', 'amp', 0], [7100, 'system', 'speaker', 0],
    [10100, 'system', 'sub', 0], [13100, 'room', null, null],
    [17100, 'room', 'speaker', 0], [20100, 'playing', null, null],
  ];
  for (const [at, page, id, instance] of expected) {
    assert.equal(queue.tick(at - 1), false);
    assert.equal(queue.tick(at), true);
    assert.equal(queue.page, page);
    assert.equal(queue.focus?.component?.id ?? null, id);
    assert.equal(queue.focus?.index ?? null, instance);
    if (id === 'speaker') assert.equal(queue.focus.members.length, 2);
    assert.equal(queue.deadline - at, id ? 3000 : page === 'playing' ? 15_000 : 4000);
  }
});

test('unchanged projections keep the current component and its remaining time', () => {
  const queue = new MusicPlaylist();
  queue.update(contextSnapshot, 0);
  queue.tick(4000);
  queue.tick(7000);
  queue.update(structuredClone(contextSnapshot), 8500);
  assert.equal(queue.focus.index, 0);
  assert.equal(queue.deadline, 10000);
  queue.update(null, 9000);
  assert.equal(queue.page, 'playing');
  assert.equal(queue.focus, null);
  assert.equal(queue.deadline, 0);
});

test('manual position selection holds the pair and keeps both saved positions', () => {
  const queue = new MusicPlaylist();
  queue.update(contextSnapshot, 0);
  queue.select('room', 20);
  queue.selectDrawingPart(1, 100);
  assert.deepEqual(queue.focus.members.map(part => part.placement.rotationDeg), [10, 350]);
  assert.equal(queue.roomHold.until, 30_100);
  assert.equal(queue.tick(33_099), false);
  assert.equal(queue.tick(33_100), true);
  assert.equal(queue.page, 'playing');
});

test('refreshing a room with repeated placement roles retains both positions', () => {
  const queue = new MusicPlaylist();
  const snapshot = structuredClone(contextSnapshot);
  snapshot.room.placements = [
    {role: 'left', xM: 1, yM: 1, rotationDeg: 0},
    {role: 'left', xM: 2, yM: 1, rotationDeg: 0},
  ];
  queue.update(snapshot, 0);
  queue.select('room', 10);
  queue.selectDrawingPart(1, 20);
  queue.update(structuredClone(snapshot), 30);
  assert.notEqual(queue.positions[0].key, queue.positions[1].key);
  assert.deepEqual(queue.focus.members.map(part => part.placement.xM), [1, 2]);
});

test('selecting either speaker gives its pair a single three-second turn', () => {
  const queue = new MusicPlaylist();
  queue.update(contextSnapshot, 0);
  assert.equal(queue.selectDrawingPart(2, 100), true);
  assert.equal(queue.focus.component.id, 'speaker');
  assert.equal(queue.focus.members.length, 2);
  assert.equal(queue.tick(3099), false);
  assert.equal(queue.tick(3100), true);
  assert.equal(queue.focus.component.id, 'sub');
});

test('a matched subwoofer pair gets one turn with both saved placements', () => {
  const snapshot = structuredClone(contextSnapshot);
  snapshot.system.components.find(part => part.id === 'sub').quantity = 2;
  snapshot.room.placements.push({role: 'subwoofer', xM: .7, yM: .8, rotationDeg: null},
    {role: 'subwoofer', xM: 4.4, yM: .8, rotationDeg: null});
  const queue = new MusicPlaylist();
  queue.update(snapshot, 0);
  assert.deepEqual(queue.parts.map(turn => turn.members.length), [1, 2, 2]);
  queue.select('room', 0);
  assert.deepEqual(queue.parts.map(turn => turn.members.length), [2, 2]);
  queue.tick(4000);
  queue.tick(7000);
  assert.equal(queue.focus.component.id, 'sub');
  assert.deepEqual(queue.focus.members.map(part => part.placement.xM), [.7, 4.4]);
  assert.equal(queue.tick(9999), false);
  assert.equal(queue.tick(10000), true);
  assert.equal(queue.page, 'playing');
});

test('uses the original Now Playing anchor and only valid HiFiSync pages', () => {
  const queue = new MusicPlaylist();
  assert.equal(queue.step(1, 0), false);
  queue.update({ room: null }, 0);
  queue.step(1, 0);
  assert.equal(queue.page, 'system');
  queue.step(1, 1);
  assert.equal(queue.page, 'playing');
  queue.update({ room: { id: 'room' } }, 2);
  queue.step(-1, 3);
  assert.equal(queue.page, 'room');
  queue.update({ room: null }, 4);
  assert.equal(queue.page, 'playing');
  queue.update(null, 5);
  assert.equal(queue.step(1, 5), false);
});

test('resumes the remaining Room time after a renewed inactivity hold', () => {
  const queue = new MusicPlaylist();
  queue.update({ room: { id: 'room' } }, 0);
  queue.step(-1, 0);
  queue.interact('touch', 12_000);
  queue.interact('touch', 25_000);
  assert.equal(queue.tick(54_999), false);
  assert.equal(queue.tick(55_000), false);
  assert.equal(queue.tick(57_999), false);
  assert.equal(queue.tick(58_000), true);
  assert.equal(queue.page, 'playing');
});

test('counts inactivity from the end of a long Room gesture', () => {
  const queue = new MusicPlaylist();
  queue.update({ room: { id: 'room' } }, 0);
  queue.step(-1, 0);
  queue.interact('begin', 14_000, 'drag');
  for (let now = 19_000; now <= 64_000; now += 5_000) {
    queue.interact('progress', now, 'drag');
    assert.equal(queue.tick(now), false);
  }
  queue.interact('end', 66_000, 'drag');
  assert.equal(queue.tick(96_999), false);
  assert.equal(queue.tick(97_000), true);
});

test('manual navigation and Room replacement clear a hold and discard a delayed end', () => {
  const queue = new MusicPlaylist();
  queue.update({ room: { id: 'room' } }, 0);
  queue.step(-1, 0);
  queue.interact('begin', 4_000, 'previous-visit');
  assert.equal(queue.select('room', 5_000), false);
  queue.step(1, 6_000);
  queue.step(-1, 7_000);
  queue.interact('end', 8_000, 'previous-visit');
  assert.equal(queue.tick(22_000), true);
  queue.step(-1, 23_000);
  queue.interact('touch', 24_000);
  queue.update({ room: { id: 'new-room' } }, 25_000);
  assert.equal(queue.page, 'playing');
  assert.equal(queue.tick(40_000), true);
});

test('only runs on the original now-playing dashboard state', () => {
  const cfg = { player: 'media_player.amp', mode: 'input_select.frame', view: 'binary_sensor.music' };
  const states = { [cfg.player]: { state: 'playing' }, [cfg.mode]: { state: 'ambient' }, [cfg.view]: { state: 'on' } };
  assert.equal(musicIsShowing(cfg, states), true);
  states[cfg.mode].state = 'controls';
  assert.equal(musicIsShowing(cfg, states), false);
  states[cfg.mode].state = 'ambient';
  states[cfg.player].state = 'paused';
  assert.equal(musicIsShowing(cfg, states), false);
});
