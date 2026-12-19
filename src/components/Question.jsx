import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, Eye, Hand, Hourglass, Plus, Radio, Send, Trophy, Undo2, X, Zap } from 'lucide-react';
import { Button } from './UI.jsx';
import Media from './Media.jsx';
import { scoreText } from '../lib.js';

function useSeconds(room) {
  const q = room.question;
  const [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick(n => n + 1), 100); return () => clearInterval(timer); }, []);
  const now = Date.now();
  const serverNow = room.serverNow + Math.max(0, now - (room.receivedAt ?? now));
  return room.paused ? q.remaining != null ? Math.ceil(q.remaining / 1000) : null : q.deadline ? Math.max(0, Math.ceil((q.deadline - serverNow) / 1000)) : null;
}

function HostControls({ room, act }) {
  const q = room.question;
  const reveal = room.phase === 'reveal';
  const players = room.members.filter(p => p.role === 'player' && p.connected && !q.passed.includes(p.id));
  const waiting = players.filter(p => !q.loaded.includes(p.id));
  const blocked = room.settings.waitForLoad && waiting.length > 0;
  const blitz = room.settings.mode === 'blitz';
  const playerControl = room.settings.buzzControl === 'players';
  const nextLabel = blitz ? room.progress.current === room.progress.total ? 'Подвести итоги' : 'Следующий вопрос' : 'К таблице';
  return <div className="host-question-panel">
    {!reveal && <div className="host-answer">
      <span><Eye size={15} /> Видно только ведущему</span>
      <p><b>Ответ:</b> {q.answers?.join(' / ') || 'Смотрите медиа в ответе'}</p>
      {q.answerContent?.length > 0 && <details className="host-media"><summary>Медиа правильного ответа</summary><Media key={`${q.id}-host-answer`} items={q.answerContent} /></details>}
      {q.hostComments && <small>{q.hostComments}</small>}
    </div>}
    {!reveal && q.status === 'reading' && <div className="load-readiness" role="status"><strong>Вопрос загружен: {players.length - waiting.length}/{players.length}</strong><span>{waiting.length ? waiting.map(p => `${p.name}${q.loadErrors.includes(p.id) ? ' — ошибка медиа' : ' — загружается'}`).join(', ') : 'Все подключённые игроки готовы.'}</span></div>}
    {!reveal && q.status === 'reading' && playerControl && <p className="risk-hint">Кнопки открывают игроки кнопкой «Готов». {q.openRequests.length > 0 ? 'Есть готовые — ожидаем загрузку остальных.' : 'Ждём первого готового игрока.'}</p>}
    {!reveal && q.status === 'answering' && q.riskPlayers.includes(q.buzzerId) && <p className="risk-hint">Игрок включил риск ×2: оценка изменит счёт на {scoreText(q.price * 2)}.</p>}
    <div className="question-controls">
      {reveal ? <Button onClick={() => act(blitz ? 'nextQuestion' : 'board')}>{nextLabel} <ArrowRight size={17} /></Button> :
        q.status === 'reading' ? <Button variant={playerControl ? 'secondary' : 'primary'} onClick={() => act('openBuzz')} disabled={room.paused || blocked}><Radio size={17} />{playerControl ? 'Открыть самому' : 'Открыть кнопки'}</Button> :
          q.status === 'answering' ? <>
            <Button onClick={() => act('judge', { correct: true })} disabled={room.paused}><Check size={18} /> Верно</Button>
            <Button variant="danger" onClick={() => act('judge', { correct: false })} disabled={room.paused}><X size={18} /> Неверно</Button>
          </> : <Button variant="secondary" onClick={() => act('extend')} disabled={room.paused}><Plus size={16} /> 15 секунд</Button>}
      {room.canUndoJudge && <Button variant="secondary" onClick={() => act('undoJudge')} disabled={room.paused}><Undo2 size={16} /> Отменить оценку</Button>}
      {!reveal && q.status === 'reading' && blocked && <Button variant="secondary" disabled={room.paused} onClick={() => { if (confirm('Не все игроки загрузили вопрос. Открыть кнопки, не дожидаясь их?')) act('openBuzz', { force: true }); }}>Открыть без ожидания</Button>}
      {!reveal && <Button variant="ghost" onClick={() => act('reveal')} disabled={room.paused}><Eye size={17} /> Показать ответ</Button>}
    </div>
  </div>;
}

function PlayerControls({ room, act, canBuzz, canPass, passed }) {
  const q = room.question;
  const [answer, setAnswer] = useState('');
  const playerControl = room.settings.buzzControl === 'players' && q.status === 'reading';
  const requested = q.openRequests.includes(room.me.id);
  const canRequest = playerControl && !room.paused && !passed && q.loaded.includes(room.me.id);
  if (room.phase === 'reveal') return <div className="player-question-panel"><p>{room.settings.bot ? 'Бот продолжит игру автоматически.' : 'Хороший вопрос! Ждём следующего.'}</p></div>;
  if (q.buzzerId === room.me.id && q.status === 'answering') return <div className="player-question-panel">
    {q.submitted ? <p><Check size={18} /> Ответ отправлен. Ведущий оценивает.</p> : <form className="answer-form" onSubmit={e => { e.preventDefault(); act('answer', { text: answer, questionId: q.id }); }}>
      <input aria-label="Ваш ответ" maxLength={500} autoFocus={room.settings.bot} placeholder={room.settings.bot ? 'Напишите ответ для бота' : q.answerTimedOut ? 'Время истекло — ждём ведущего' : 'Ответьте голосом или напишите здесь'} value={answer} onChange={e => setAnswer(e.target.value)} disabled={q.answerTimedOut || room.paused} />
      <Button type="submit" disabled={!answer.trim() || q.answerTimedOut || room.paused}><Send size={17} /> Ответить</Button>
    </form>}
  </div>;
  if (room.me.role !== 'player') return <div className="player-question-panel"><p><Eye size={17} /> Вы наблюдаете за игрой.</p></div>;
  const status = passed ? 'Пас — вы пропускаете вопрос' : q.attempts.includes(room.me.id) ? (room.settings.bot ? 'Ответ не засчитан' : 'Вы уже отвечали') : q.status === 'reading' ? playerControl ? 'Кнопки откроет первый готовый игрок' : room.settings.bot ? 'Бот скоро откроет кнопки' : 'Ведущий скоро откроет кнопки' : q.status === 'timeup' ? 'Время на вопрос истекло' : q.status === 'open' ? 'Загружаем вопрос…' : 'Сейчас отвечает другой игрок';
  return <div className="player-question-panel">
    {room.settings.mode === 'risk' && !passed && !q.attempts.includes(room.me.id) && <label className="risk-choice"><input type="checkbox" aria-label="Риск ×2" checked={q.riskPlayers.includes(room.me.id)} disabled={room.paused || !canPass} onChange={e => act('risk', { enabled: e.target.checked, questionId: q.id })} /><span><b>Риск ×2</b> Удвоить очки и штраф за свой ответ</span></label>}
    <div className="player-actions">
      {playerControl && !passed ? <Button className="ready-question-button" disabled={!canRequest || requested} onClick={() => act('requestBuzz', { questionId: q.id })}><Radio size={21} /><span>{requested ? 'Вы готовы — ждём загрузки остальных' : !q.loaded.includes(room.me.id) ? 'Загружаем вопрос…' : 'Готов — открыть кнопки'}</span></Button> :
      <button className={`buzz-button ${canBuzz ? 'buzz-active' : ''}`} disabled={!canBuzz} onClick={() => act('buzz', { questionId: q.id })}>
        {passed ? <Hand size={24} /> : <Zap size={24} />}<span>{canBuzz ? 'Я знаю ответ!' : status}</span>{canBuzz && <kbd>ПРОБЕЛ</kbd>}
      </button>}
      {!passed && !q.attempts.includes(room.me.id) && <Button variant="secondary" className="pass-button" aria-label="Пас" title="Пропустить этот вопрос без штрафа (P / З)" disabled={!canPass} onClick={() => act('pass', { questionId: q.id })}><Hand size={18} /><span>Пас</span><kbd>P</kbd></Button>}
    </div>
    {playerControl && !passed && <p className="pass-hint">«Готов» открывает кнопки для всех. {room.settings.waitForLoad ? 'Если кто-то ещё загружается, дождёмся его автоматически.' : 'Сразу после этого можно нажимать кнопку ответа.'}</p>}
    {room.settings.bot && canBuzz && !q.extraBy && <Button variant="secondary" onClick={() => act('requestTime', { questionId: q.id })}><Plus size={16} />Попросить у бота ещё 15 секунд</Button>}
    <p className="pass-hint">{passed ? 'Очки не сняты. На следующем вопросе кнопка снова будет доступна.' : 'Пас — без штрафа. Если никто не захочет отвечать, покажем правильный ответ.'}</p>
  </div>;
}

export default function Question({ room, act }) {
  const q = room.question;
  const host = room.me.role === 'host';
  const reveal = room.phase === 'reveal';
  const answering = room.members.find(p => p.id === q.buzzerId);
  const mine = q.buzzerId === room.me.id;
  const passed = q.passed.includes(room.me.id);
  const seconds = useSeconds(room);
  const canTry = !reveal && !room.paused && room.me.role === 'player' && !passed && !q.attempts.includes(room.me.id);
  const canBuzz = canTry && q.status === 'open' && (!room.settings.waitForLoad || q.forceOpened || q.loaded.includes(room.me.id));
  const canPass = canTry && !mine && ['reading', 'open', 'answering'].includes(q.status);
  const loaded = useCallback(ok => {
    if (room.me.role === 'player') act('questionLoaded', { questionId: q.id, ok });
  }, [room.me.role, q.id, act]);
  useEffect(() => {
    function key(e) {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(e.target.tagName) || e.target.isContentEditable || document.querySelector('dialog[open]')) return;
      if (e.code === 'Space' && canBuzz) { e.preventDefault(); act('buzz', { questionId: q.id }); }
      if (e.code === 'KeyP' && canPass) { e.preventDefault(); act('pass', { questionId: q.id }); }
    }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [canBuzz, canPass, act, q.id]);
  const label = reveal ? 'ПРАВИЛЬНЫЙ ОТВЕТ' : q.status === 'reading' ? 'ЧИТАЕМ ВОПРОС' : q.status === 'open' ? 'КНОПКИ ОТКРЫТЫ' : q.status === 'answering' ? `ОТВЕЧАЕТ ${answering?.name || 'ИГРОК'}` : 'ВРЕМЯ ИСТЕКЛО';
  return <section className="question-panel">
    <div className="question-stage">
      <div className="question-stage-header"><span>{q.theme}</span><b>{scoreText(q.price)}<small>ОЧКОВ</small></b></div>
      <div className="question-reading-status"><span className={`status-dot ${q.status === 'open' ? '' : 'status-dot-muted'}`} />{label}{seconds !== null && <span className={`question-clock ${seconds <= 5 ? 'clock-warning' : ''}`}><Hourglass size={14} />{seconds} с</span>}</div>
      {seconds !== null && <progress className={`stage-timer ${seconds <= 5 ? 'stage-timer-warning' : ''}`} aria-label="Осталось времени" max={Math.max(seconds, reveal ? 7 : q.status === 'answering' ? room.settings.answerSeconds : room.settings.questionSeconds + (q.extraBy ? 15 : 0))} value={seconds} />}
      {reveal ? <div className="revealed-answer">
        <span className="answer-mark"><Check size={30} /></span><h2>{q.answers?.join(' / ') || 'Ответ указан в медиа'}</h2>
        <Media key={`${q.id}-answer`} items={q.answerContent || []} />
        {q.closeReason === 'ungradable' && <p>Бот не может проверить этот вопрос. Пропуск без штрафа.</p>}
        {q.outcome && <div className="outcome"><Trophy size={16} />{q.outcome.name} · +{q.outcome.delta}</div>}
        {q.closeReason === 'everyoneDone' && <p className="answer-comment"><Hand size={15} /> Все доступные игроки ответили или выбрали «Пас».</p>}
        {q.comments && <p className="answer-comment">{q.comments}</p>}
      </div> : <Media key={q.id} items={q.content} onReady={loaded} />}
      {!reveal && q.status === 'answering' && <div className="buzzer-notice"><Zap size={20} /><span>{mine ? 'Вы первый! Дайте ответ.' : `${answering?.name || 'Игрок'} нажал первым.`}{q.answerTimedOut && ' Время ответа истекло.'}{q.submitted && (host || mine) && <strong>«{q.submitted}»</strong>}</span></div>}
      {!reveal && q.extraBy && <div className="passed-note" role="status">Бот добавил 15 секунд всем по просьбе игрока {room.members.find(p => p.id === q.extraBy)?.name || 'за столом'}</div>}
      {!reveal && q.passed.length > 0 && <div className="passed-note" role="status"><Hand size={14} />Пас: {room.members.filter(p => q.passed.includes(p.id)).map(p => p.name).join(', ')}</div>}
      {!reveal && q.openedBy && room.settings.buzzControl === 'players' && <div className="passed-note">Кнопки открыл: {room.members.find(p => p.id === q.openedBy)?.name || 'ведущий'}</div>}
    </div>
    {host ? <HostControls room={room} act={act} /> : <PlayerControls room={room} act={act} canBuzz={canBuzz} canPass={canPass} passed={passed} />}
  </section>;
}
