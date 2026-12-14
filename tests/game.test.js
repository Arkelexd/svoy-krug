import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/game.js';
import { makeDemo } from '../server/demo.js';

function setup(opts = {}) {
  const room = new Room({ name: 'Тест', hostName: 'Ведущий', pack: makeDemo(), ...opts });
  const a = room.join({ name: 'Аня' }); const b = room.join({ name: 'Борис' });
  room.connect(room.host, 'host'); room.connect(a, 'a'); room.connect(b, 'b');
  return { room, a, b, host: room.host };
}
function open(room, host) { room.action(host, 'start'); room.action(host, 'select', { id: 'r0t0q0' }); room.action(host, 'openBuzz'); }

test('only the first accepted buzzer gets the answer; players never receive answers early', () => {
  const { room, a, b, host } = setup(); open(room, host);
  assert.equal(room.view(a).question.answers, undefined);
  assert.equal(room.view(b).question.answerContent, undefined);
  assert.equal(room.view(host).question.answers[0], 'Гарри Поттер');
  room.action(a, 'buzz'); assert.throws(() => room.action(b, 'buzz'), /нельзя/);
  room.action(a, 'answer', { text: 'Гарри Поттер' });
  assert.equal(room.view(host).question.submitted, 'Гарри Поттер');
  assert.equal(room.view(b).question.submitted, '');
  assert.throws(() => room.action(a, 'judge', { correct: true }), /ведущему/);
  room.action(host, 'judge', { correct: true });
  assert.equal(a.score, 100); assert.equal(room.phase, 'reveal'); assert.equal(room.chooserId, a.id);
  assert.equal(room.view(b).question.answers[0], 'Гарри Поттер');
  assert.throws(() => room.action(host, 'judge', { correct: true }), /Нет ответа/);
});
test('incorrect answer deducts score once, reopens buttons, and blocks a second try', () => {
  const { room, a, b, host } = setup(); open(room, host);
  room.action(a, 'buzz'); room.action(host, 'judge', { correct: false });
  assert.equal(a.score, -100); assert.equal(room.question.status, 'open');
  assert.throws(() => room.action(a, 'buzz'), /уже отвечали/);
  room.action(b, 'buzz'); room.action(host, 'judge', { correct: false });
  assert.equal(b.score, -100); assert.equal(room.question.status, 'timeup');
});
test('no-penalty mode, manual score correction, and chooser authorization', () => {
  const { room, a, b, host } = setup({ negative: false }); open(room, host);
  room.action(a, 'buzz'); room.action(host, 'judge', { correct: false }); assert.equal(a.score, 0);
  room.action(host, 'score', { id: a.id, score: 2400 }); assert.equal(a.score, 2400);
  assert.throws(() => room.action(b, 'score', { id: b.id, score: 999999 }), /ведущему/);
  assert.throws(() => room.action(host, 'score', { id: a.id, score: 1.5 }), /целое/);
  room.action(host, 'reveal'); room.action(host, 'board');
  assert.throws(() => room.action(b, 'select', { id: 'r0t0q1' }), /выбирает/);
  room.action(a, 'select', { id: 'r0t0q1' });
});
test('deadlines prevent late buzzes and answers; answering timeout awaits host judgement', () => {
  const { room, a, host } = setup(); open(room, host);
  room.question.deadline = Date.now() - 1;
  assert.throws(() => room.action(a, 'buzz'), /нельзя/); assert.equal(room.question.status, 'timeup');
  room.action(host, 'extend'); room.action(a, 'buzz'); room.question.deadline = Date.now() - 1;
  assert.throws(() => room.action(a, 'answer', { text: 'late' }), /время истекло/);
  assert.equal(room.question.answerTimedOut, true); room.action(host, 'judge', { correct: true }); assert.equal(a.score, 100);
});
test('pause freezes the deadline, host disconnect pauses, and reconnection preserves scores', () => {
  const { room, a, host } = setup(); open(room, host);
  room.action(host, 'pause'); assert.ok(room.question.remaining > 0); assert.equal(room.question.deadline, null);
  assert.throws(() => room.action(a, 'buzz'), /паузе/); assert.equal(room.tick(Date.now() + 999999), false);
  room.action(host, 'pause'); assert.ok(room.question.deadline > Date.now());
  room.disconnect(host, 'host'); assert.equal(room.paused, true);
  assert.equal(room.authenticate(a.token), a); room.connect(host, 'newhost'); room.action(host, 'pause'); assert.equal(room.paused, false);
});
test('password, spectator, duplicate names, and active-game admission rules', () => {
  const { room, a, host } = (() => {
    const room = new Room({ hostName: 'Ведущий', password: '12345', pack: makeDemo() });
    const a = room.join({ name: 'Аня', password: '12345' }); return { room, a, host: room.host };
  })();
  assert.throws(() => room.join({ name: 'Гость', password: 'bad' }), /пароль/);
  assert.throws(() => room.join({ name: 'аня', password: '12345' }), /занято/);
  room.action(host, 'start'); assert.throws(() => room.join({ name: 'Гость', password: '12345' }), /началась/);
  const spectator = room.join({ name: 'Зритель', password: '12345', role: 'spectator' });
  room.action(host, 'select', { id: 'r0t0q0' }); room.action(host, 'openBuzz');
  assert.throws(() => room.action(spectator, 'buzz'), /нельзя/);
  assert.equal(JSON.stringify(room.view(a)).includes(host.token), false);
  assert.equal(JSON.stringify(room.view(a)).includes('passwordHash'), false);
});
test('round transition and new game reset used cells and scores', () => {
  const { room, a, host } = setup(); open(room, host); room.action(a, 'buzz'); room.action(host, 'judge', { correct: true });
  room.action(host, 'board'); assert.throws(() => room.action(a, 'select', { id: 'r0t0q0' }), /недоступен/);
  room.action(host, 'nextRound'); assert.equal(room.roundIndex, 1);
  room.action(host, 'finish'); assert.equal(room.phase, 'finished');
  room.action(host, 'reset'); assert.equal(room.phase, 'lobby'); assert.equal(room.used.size, 0); assert.equal(room.roundIndex, 0); assert.equal(a.score, 0);
});

test('pass is personal, costs no points, blocks buzzing and survives reconnecting', () => {
  const { room, a, b, host } = setup(); open(room, host);
  room.action(a, 'pass', { questionId: room.question.id });
  assert.equal(a.score, 0); assert.equal(room.phase, 'question');
  assert.deepEqual(room.view(b).question.passed, [a.id]);
  assert.equal(room.view(b).question.answers, undefined);
  assert.throws(() => room.action(a, 'buzz'), /Пас/);
  assert.throws(() => room.action(a, 'pass'), /уже ответили/);
  room.disconnect(a, 'a'); room.connect(a, 'new-a');
  assert.deepEqual(room.view(a).question.passed, [a.id]);
  room.action(b, 'buzz'); room.action(host, 'judge', { correct: true });
  assert.equal(a.score, 0); assert.equal(b.score, 100);
});

test('all passing reveals the answer immediately and clears the deadline', () => {
  const { room, a, b, host } = setup(); open(room, host);
  room.action(a, 'pass'); room.action(b, 'pass');
  assert.equal(room.phase, 'reveal'); assert.equal(room.question.deadline, null);
  assert.equal(room.question.closeReason, 'everyoneDone');
  assert.equal(room.view(a).question.answers[0], 'Гарри Поттер');
  assert.equal(a.score, 0); assert.equal(b.score, 0);
  room.action(host, 'board'); room.action(host, 'select', { id: 'r0t0q1' });
  assert.deepEqual(room.question.passed, []);
  room.action(a, 'pass'); room.action(b, 'pass');
  assert.equal(room.phase, 'reveal'); // Passing during reading also skips the question.
});

test('passing while someone answers waits for their judgement and never avoids a penalty', () => {
  const { room, a, b, host } = setup(); open(room, host);
  room.action(a, 'buzz'); room.action(b, 'pass');
  assert.equal(room.phase, 'question'); assert.equal(room.question.status, 'answering');
  assert.throws(() => room.action(a, 'pass'), /оценки ведущего/);
  room.action(host, 'judge', { correct: false });
  assert.equal(a.score, -100); assert.equal(b.score, 0); assert.equal(room.phase, 'reveal');
});

test('spectators, host, pause, closed deadlines, and stale question actions cannot pass', () => {
  const { room, a, host } = setup();
  const spectator = room.join({ name: 'Зритель', role: 'spectator' });
  assert.throws(() => room.action(a, 'pass'), /нельзя/); open(room, host);
  assert.throws(() => room.action(host, 'pass'), /нельзя/);
  assert.throws(() => room.action(spectator, 'pass'), /нельзя/);
  assert.throws(() => room.action(a, 'pass', { questionId: 'old-question' }), /завершён/);
  room.action(host, 'pause'); assert.throws(() => room.action(a, 'pass'), /паузе/);
  room.action(host, 'pause'); room.question.deadline = Date.now() - 1;
  assert.throws(() => room.action(a, 'pass'), /нельзя/);
});

test('offline seats do not prevent active players from skipping, but one pass never affects another active seat', () => {
  const { room, a, b, host } = setup(); open(room, host);
  room.disconnect(b, 'b'); room.action(a, 'pass'); assert.equal(room.phase, 'reveal');
  assert.equal(a.score, 0); assert.equal(b.score, 0);
});

test('host can undo correct or incorrect judgement exactly once and then re-evaluate', () => {
  const { room, a, b, host } = setup(); open(room, host);
  room.action(a, 'buzz'); room.action(a, 'answer', { text: 'Гарри Поттер' });
  room.action(host, 'judge', { correct: false });
  assert.equal(a.score, -100); assert.equal(room.view(host).canUndoJudge, true);
  assert.equal(room.view(b).canUndoJudge, undefined);
  assert.throws(() => room.action(a, 'undoJudge'), /ведущему/);
  room.action(host, 'undoJudge'); assert.equal(a.score, 0);
  assert.equal(room.phase, 'question'); assert.equal(room.question.buzzerId, a.id);
  assert.equal(room.question.submitted, 'Гарри Поттер');
  assert.throws(() => room.action(host, 'undoJudge'), /Нет оценки/);
  room.action(host, 'judge', { correct: true }); assert.equal(a.score, 100);
  room.action(host, 'undoJudge'); assert.equal(a.score, 0);
  assert.equal(room.question.status, 'answering');
  room.action(host, 'judge', { correct: true }); room.action(host, 'board');
  assert.throws(() => room.action(host, 'undoJudge'), /Нет оценки/);
});

test('new buzzes, passes and manual score changes invalidate an earlier undo', () => {
  for (const change of ['buzz', 'pass', 'score']) {
    const { room, a, b, host } = setup(); open(room, host);
    room.action(a, 'buzz'); room.action(host, 'judge', { correct: false });
    if (change === 'score') room.action(host, 'score', { id: a.id, score: 50 });
    else room.action(b, change);
    assert.equal(room.view(host).canUndoJudge, false);
    assert.throws(() => room.action(host, 'undoJudge'), /Нет оценки/);
  }
});
