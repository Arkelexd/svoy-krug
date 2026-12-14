import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/game.js';
import { makeDemo } from '../server/demo.js';

function setup(options = {}) {
  const room = new Room({ hostName: 'Ведущий', pack: makeDemo(), ...options });
  const a = room.join({ name: 'Аня' }); const b = room.join({ name: 'Борис' });
  room.connect(room.host, 'h'); room.connect(a, 'a'); room.connect(b, 'b');
  return { room, a, b, host: room.host };
}
function choose(room, host) { room.action(host, 'start'); room.action(host, 'select', { id: 'r0t0q0' }); }

test('blitz draws unique questions, skips the table and ends at the configured length', () => {
  const { room, a, b, host } = setup({ mode: 'blitz', blitzQuestions: 5 });
  room.action(host, 'start'); assert.equal(room.phase, 'question');
  assert.equal(room.view(a).chooserId, null);
  assert.equal(room.settings.questionSeconds, 15); assert.equal(room.settings.answerSeconds, 10);
  const ids = new Set();
  for (let i = 0; i < 5; i++) {
    assert.equal(room.view(a).progress.current, i + 1); assert.equal(room.view(a).progress.total, 5);
    assert.equal(room.view(a).question.answers, undefined);
    ids.add(room.question.id);
    assert.ok(room.currentItem); room.action(a, 'pass'); room.action(b, 'pass');
    assert.equal(room.phase, 'reveal');
    assert.throws(() => room.action(host, 'board'), /блице/);
    assert.throws(() => room.action(a, 'nextQuestion'), /ведущему/);
    room.action(host, 'nextQuestion');
  }
  assert.equal(ids.size, 5); assert.equal(room.phase, 'finished');
  assert.throws(() => room.action(host, 'nextQuestion'), /раскройте/);
  room.action(host, 'reset'); assert.equal(room.phase, 'lobby'); assert.equal(room.blitzQueue.length, 0);
  room.action(host, 'start'); assert.equal(room.phase, 'question'); assert.equal(room.used.size, 1);
});

test('a short SIQ stops blitz at its available count and never repeats a question', () => {
  const pack = makeDemo(); pack.rounds = [pack.rounds[0]]; pack.rounds[0].themes = [pack.rounds[0].themes[0]]; pack.rounds[0].themes[0].questions = pack.rounds[0].themes[0].questions.slice(0, 2);
  const { room, host } = setup({ pack, mode: 'blitz', blitzQuestions: 20 }); room.action(host, 'start');
  assert.equal(room.view(host).progress.total, 2);
  room.action(host, 'reveal'); room.action(host, 'nextQuestion'); room.action(host, 'reveal'); room.action(host, 'nextQuestion');
  assert.equal(room.phase, 'finished'); assert.equal(room.used.size, 2);
});

test('risk is opt-in before buzzing, doubles the server-side score, and keeps undo correct', () => {
  const { room, a, host } = setup({ mode: 'risk', negative: false }); choose(room, host);
  assert.equal(room.settings.negative, true);
  room.action(a, 'risk', { enabled: true }); room.action(host, 'openBuzz'); room.action(a, 'buzz');
  assert.throws(() => room.action(a, 'risk', { enabled: false }), /нельзя/);
  room.action(host, 'judge', { correct: false, multiplier: 500 }); assert.equal(a.score, -200);
  room.action(host, 'undoJudge'); assert.equal(a.score, 0); assert.ok(room.question.riskPlayers.includes(a.id));
  room.action(host, 'judge', { correct: true, multiplier: 500 }); assert.equal(a.score, 200);
  assert.equal(room.question.outcome.delta, 200);
});

test('risk can be cancelled before a buzz; passing remains free; choice resets each question', () => {
  const { room, a, b, host } = setup({ mode: 'risk' }); choose(room, host);
  room.action(a, 'risk', { enabled: true }); room.action(a, 'risk', { enabled: false });
  room.action(host, 'openBuzz'); room.action(a, 'buzz'); room.action(host, 'judge', { correct: true }); assert.equal(a.score, 100);
  room.action(host, 'board'); room.action(host, 'select', { id: 'r0t0q1' }); assert.deepEqual(room.question.riskPlayers, []);
  room.action(a, 'risk', { enabled: true }); room.action(a, 'pass'); room.action(b, 'pass'); assert.equal(a.score, 100);
});

test('risk cannot be set in classic mode, by spectators or after passing', () => {
  const first = setup(); choose(first.room, first.host); assert.throws(() => first.room.action(first.a, 'risk', { enabled: true }), /нельзя/);
  const { room, a, host } = setup({ mode: 'risk' }); const spectator = room.join({ name: 'Зритель', role: 'spectator' }); choose(room, host);
  assert.throws(() => room.action(host, 'risk', { enabled: true }), /нельзя/);
  assert.throws(() => room.action(spectator, 'risk', { enabled: true }), /нельзя/);
  room.action(a, 'pass'); assert.throws(() => room.action(a, 'risk', { enabled: true }), /нельзя/);
  assert.throws(() => setup({ mode: 'unknown' }), /режим/);
});

test('loading gate waits for all active players; a player cannot confirm another player', () => {
  const { room, a, b, host } = setup({ waitForLoad: true }); choose(room, host);
  assert.throws(() => room.action(host, 'openBuzz'), /загрузили/);
  room.action(a, 'questionLoaded', { questionId: room.question.id, ok: true, memberId: b.id });
  assert.deepEqual(room.question.loaded, [a.id]);
  assert.throws(() => room.action(host, 'openBuzz'), /загрузили/);
  room.action(b, 'questionLoaded', { questionId: room.question.id, ok: true });
  room.action(host, 'openBuzz'); assert.equal(room.question.status, 'open');
});

test('loading errors require an explicit host override and stale acknowledgements are ignored', () => {
  const { room, a, b, host } = setup({ waitForLoad: true }); choose(room, host);
  room.action(a, 'questionLoaded', { questionId: room.question.id, ok: true });
  room.action(b, 'questionLoaded', { questionId: room.question.id, ok: false });
  assert.deepEqual(room.question.loadErrors, [b.id]);
  assert.throws(() => room.action(host, 'openBuzz', { force: 'true' }), /загрузили/);
  assert.throws(() => room.action(b, 'openBuzz', { force: true }), /ведущему/);
  room.action(host, 'openBuzz', { force: true }); assert.equal(room.question.status, 'open');
  room.action(a, 'questionLoaded', { questionId: 'old', ok: false }); assert.deepEqual(room.question.loadErrors, [b.id]);
  room.action(host, 'reveal'); room.action(host, 'board');
  assert.doesNotThrow(() => room.action(b, 'questionLoaded', { questionId: 'old', ok: true }));
});

test('passed and disconnected seats do not block loading; load acknowledgements are accepted on pause', () => {
  const { room, a, b, host } = setup({ waitForLoad: true }); choose(room, host);
  room.action(host, 'pause'); room.action(a, 'questionLoaded', { questionId: room.question.id, ok: true });
  room.action(host, 'pause'); room.action(b, 'pass'); room.action(host, 'openBuzz'); assert.equal(room.question.status, 'open');
  const second = setup({ waitForLoad: true }); choose(second.room, second.host); second.room.disconnect(second.b, 'b');
  second.room.action(second.a, 'questionLoaded', { questionId: second.room.question.id, ok: true }); second.room.action(second.host, 'openBuzz');
  assert.equal(second.room.question.status, 'open');
});

test('a returning player must load the current question again unless the host explicitly bypassed waiting', () => {
  const { room, a, b, host } = setup({ waitForLoad: true }); choose(room, host);
  for (const p of [a, b]) room.action(p, 'questionLoaded', { questionId: room.question.id, ok: true });
  room.action(host, 'openBuzz'); room.disconnect(b, 'b'); room.connect(b, 'new-b');
  assert.throws(() => room.action(b, 'buzz'), /загрузки/);
  room.action(b, 'questionLoaded', { questionId: room.question.id, ok: true });
  room.action(b, 'buzz'); assert.equal(room.question.buzzerId, b.id);
  const forced = setup({ waitForLoad: true }); choose(forced.room, forced.host);
  forced.room.action(forced.host, 'openBuzz', { force: true }); forced.room.action(forced.a, 'buzz');
  assert.equal(forced.room.question.buzzerId, forced.a.id);
});
