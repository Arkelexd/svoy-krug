import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/game.js';
import { makeDemo } from '../server/demo.js';
function setup(options = {}) {
  const room = new Room({ pack: makeDemo(), hostName: 'Ведущий', buzzControl: 'players', waitForLoad: true, ...options });
  const a = room.join({ name: 'Аня' }); const b = room.join({ name: 'Борис' });
  room.connect(room.host, 'h'); room.connect(a, 'a'); room.connect(b, 'b');
  room.action(room.host, 'start'); if (room.phase === 'board') room.action(room.host, 'select', { id: 'r0t0q0' });
  const loaded = p => room.action(p, 'questionLoaded', { questionId: room.question.id, ok: true });
  return { room, a, b, host: room.host, loaded };
}
test('first ready player opens for everyone without taking the right to answer', () => {
  const { room, a, b, loaded } = setup(); loaded(a); loaded(b);
  room.action(a, 'requestBuzz'); assert.equal(room.question.status, 'open');
  assert.equal(room.question.openedBy, a.id); assert.equal(room.question.buzzerId, null); assert.deepEqual(room.question.attempts, []);
  room.action(b, 'buzz'); assert.equal(room.question.buzzerId, b.id);
});
test('a ready request waits for loading, then opens automatically and starts a fresh timer', () => {
  const { room, a, b, loaded } = setup(); loaded(a); room.action(a, 'requestBuzz');
  assert.equal(room.question.status, 'reading'); assert.equal(room.question.deadline, null);
  assert.deepEqual(room.question.openRequests, [a.id]); loaded(b);
  assert.equal(room.question.status, 'open'); assert.ok(room.question.deadline >= Date.now() + 29000);
});
test('simultaneous ready requests never reset the timer or change the opener', () => {
  const { room, a, b, loaded } = setup(); loaded(a); loaded(b); room.action(a, 'requestBuzz');
  const deadline = room.question.deadline; room.action(b, 'requestBuzz'); room.action(a, 'requestBuzz');
  assert.equal(room.question.deadline, deadline); assert.equal(room.question.openedBy, a.id);
});
test('unloaded players, passed seats, spectators and paused games cannot start buttons', () => {
  const { room, a, b, host, loaded } = setup();
  assert.throws(() => room.action(a, 'requestBuzz'), /загрузите/);
  assert.throws(() => room.action(host, 'requestBuzz'), /не открывают/);
  const spectator = room.join({ name: 'Гость', role: 'spectator' }); assert.throws(() => room.action(spectator, 'requestBuzz'), /не открывают/);
  loaded(a); loaded(b); room.action(host, 'pause'); assert.throws(() => room.action(a, 'requestBuzz'), /паузе/);
  room.action(host, 'pause'); room.action(a, 'pass'); assert.throws(() => room.action(a, 'requestBuzz'), /После паса/);
});
test('loading on pause does not auto-open; resuming fulfils the pending request', () => {
  const { room, a, b, host, loaded } = setup(); loaded(a); room.action(a, 'requestBuzz');
  room.action(host, 'pause'); loaded(b); assert.equal(room.question.status, 'reading');
  room.action(host, 'pause'); assert.equal(room.question.status, 'open');
});
test('a departed or passed requester is ignored, and another ready player can replace them', () => {
  const { room, a, b, loaded } = setup(); loaded(a); room.action(a, 'requestBuzz'); room.disconnect(a, 'a'); loaded(b);
  assert.equal(room.question.status, 'reading'); room.action(b, 'requestBuzz'); assert.equal(room.question.openedBy, b.id);
  const second = setup(); second.loaded(second.a); second.room.action(second.a, 'requestBuzz'); second.room.action(second.a, 'pass'); second.loaded(second.b);
  assert.equal(second.room.question.status, 'reading'); second.room.action(second.b, 'requestBuzz'); assert.equal(second.room.question.openedBy, second.b.id);
});
test('host mode is preserved, switching is limited to the lobby, and readiness resets per question', () => {
  const { room, a, host, loaded } = setup({ buzzControl: 'host' }); loaded(a);
  assert.throws(() => room.action(a, 'requestBuzz'), /не открывают/);
  assert.throws(() => room.action(host, 'setBuzzControl', { value: 'players' }), /лобби/);
  room.action(host, 'reveal'); room.action(host, 'board'); room.action(host, 'select', { id: 'r0t0q1' });
  assert.deepEqual(room.question.openRequests, []); assert.equal(room.question.openedBy, null);
  room.action(host, 'finish'); room.action(host, 'reset'); room.action(host, 'setBuzzControl', { value: 'players' }); assert.equal(room.settings.buzzControl, 'players');
  assert.throws(() => room.action(a, 'setBuzzControl', { value: 'host' }), /ведущему/);
});
test('players can open in blitz/risk; loading may be disabled but opener must receive own question', () => {
  for (const mode of ['blitz', 'risk']) {
    const { room, a, loaded } = setup({ mode, waitForLoad: false }); loaded(a); room.action(a, 'requestBuzz');
    assert.equal(room.question.status, 'open'); assert.equal(room.question.openedBy, a.id);
  }
});
