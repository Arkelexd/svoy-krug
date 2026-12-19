import { matches, variants } from './bot.js';
import { randomBytes, randomUUID, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { packageSummary } from './demo.js';

export const clean = (value, max = 40) => String(value ?? '').trim().slice(0, max);
const token = () => randomBytes(32).toString('hex');
const assert = (ok, message) => { if (!ok) throw new Error(message); };

export class Room {
  constructor({ name, hostName, password, pack, questionSeconds = 30, negative = true, mode = 'classic', blitzQuestions = 10, waitForLoad = false, buzzControl = 'host', bot = false }) {
    this.id = randomBytes(3).toString('hex').toUpperCase();
    this.name = clean(name) || 'Вечер в своём кругу';
    this.salt = randomBytes(16).toString('hex');
    this.passwordHash = password ? scryptSync(clean(password, 80), this.salt, 32) : null;
    this.pack = pack; this.phase = 'lobby'; this.roundIndex = 0; this.used = new Set();
    assert(['classic', 'blitz', 'risk'].includes(mode), 'Неизвестный режим игры.');
    assert(['host', 'players'].includes(buzzControl), 'Выберите, кто открывает кнопки.');
    assert(typeof bot === 'boolean', 'Неверный тип ведущего.');
    this.settings = { mode, bot, buzzControl: bot ? 'bot' : buzzControl, blitzQuestions: [5, 10, 20].includes(Number(blitzQuestions)) ? Number(blitzQuestions) : 10, waitForLoad: waitForLoad === true, questionSeconds: mode === 'blitz' ? 15 : Math.max(10, Math.min(120, Number(questionSeconds) || 30)), answerSeconds: mode === 'blitz' ? 10 : 20, negative: mode === 'risk' || negative !== false };
    this.blitzQueue = []; this.blitzIndex = 0;
    this.members = new Map(); this.chat = []; this.log = []; this.question = null; this.paused = false; this.chooserId = null; this.lastJudgement = null;
    this.createdAt = Date.now(); this.lastActivity = Date.now();
    const host = this.addMember(hostName || (bot ? 'Игрок' : 'Ведущий'), bot ? 'player' : 'host'); this.hostId = host.id;
    this.note('Комната создана. Можно звать друзей.');
  }
  addMember(name, role) {
    name = clean(name, 24);
    assert(name, 'Введите имя.');
    assert(![...this.members.values()].some(p => p.name.toLocaleLowerCase() === name.toLocaleLowerCase()), 'Это имя уже занято.');
    const member = { id: randomUUID(), token: token(), name, role, score: 0, ready: false, sockets: new Set() };
    this.members.set(member.id, member); return member;
  }
  join({ name, password, role = 'player' }) {
    assert(this.phase !== 'finished', 'Игра уже завершена. Попросите ведущего начать новую.');
    if (this.passwordHash) assert(timingSafeEqual(scryptSync(clean(password, 80), this.salt, 32), this.passwordHash), 'Неверный пароль комнаты.');
    assert(role === 'player' || role === 'spectator', 'Неизвестная роль.');
    assert(this.members.size < 33, 'Комната заполнена.');
    if (role === 'player') {
      assert(this.players.length < 12, 'В комнате уже 12 игроков. Можно присоединиться зрителем.');
      assert(this.phase === 'lobby', 'Игра началась. Можно присоединиться зрителем.');
    }
    if (role === 'spectator') assert([...this.members.values()].filter(p => p.role === 'spectator').length < 20, 'В комнате уже 20 зрителей.');
    const member = this.addMember(name, role); this.note(`${member.name} присоединился${role === 'spectator' ? ' как зритель' : ''}.`); return member;
  }
  get players() { return [...this.members.values()].filter(p => p.role === 'player'); }
  get round() { return this.pack.rounds[this.roundIndex]; }
  get host() { return this.members.get(this.hostId); }
  authenticate(value) { return [...this.members.values()].find(p => p.token === value); }
  note(message) { this.log.push({ id: randomUUID(), text: message, at: Date.now() }); this.log = this.log.slice(-60); this.lastActivity = Date.now(); }
  connect(member, socketId) { member.sockets.add(socketId); this.lastActivity = Date.now(); }
  disconnect(member, socketId) {
    member.sockets.delete(socketId);
    if (!member.sockets.size && member.role === 'player' && this.question) {
      this.question.loaded = this.question.loaded.filter(id => id !== member.id);
      this.question.loadErrors = this.question.loadErrors.filter(id => id !== member.id);
    }
    if (!member.sockets.size && member.id === this.hostId && ['board', 'question', 'reveal'].includes(this.phase) && !this.paused) {
      this.pause(); this.note('Создатель отключился. Игра на паузе.');
    }
    if (this.settings.bot && this.chooserId === member.id && !member.sockets.size)
      this.chooserId = this.players.find(p => p.sockets.size)?.id || this.hostId;
    this.tryPlayerOpen();
  }
  pause() {
    this.paused = true;
    if (this.boardUntil) { this.boardLeft = this.boardUntil - Date.now(); this.boardUntil = null; }
    if (this.question?.deadline) { this.question.remaining = Math.max(0, this.question.deadline - Date.now()); this.question.deadline = null; }
  }
  resume() {
    this.paused = false;
    if (this.boardLeft != null) { this.boardUntil = Date.now() + this.boardLeft; this.boardLeft = null; }
    if (this.question && this.question.remaining != null) { this.question.deadline = Date.now() + this.question.remaining; delete this.question.remaining; }
    this.tryPlayerOpen();
  }
  setPack(pack) {
    assert(this.phase === 'lobby', 'Пакет можно менять только до начала игры.');
    this.pack = pack; this.note(`Выбран пакет «${pack.name}».`);
  }
  canAnswer(player) {
    const q = this.question;
    return !!q && player.role === 'player' && player.sockets.size > 0 && !q.attempts.includes(player.id) && !q.passed.includes(player.id);
  }
  get allLoaded() {
    return this.players.filter(p => this.canAnswer(p)).every(p => this.question.loaded.includes(p.id));
  }
  openButtons({ force = false, opener = null } = {}) {
    const q = this.question;
    assert(this.phase === 'question' && q.status === 'reading', 'Кнопки уже открыты.');
    assert(!this.settings.waitForLoad || this.allLoaded || force, 'Не все игроки загрузили вопрос. Дождитесь их или откройте кнопки принудительно.');
    if (force && !this.settings.bot && !this.allLoaded) this.note('Ведущий открыл кнопки до завершения загрузки у всех игроков.');
    q.forceOpened = force; q.openedBy = opener?.id || this.hostId;
    q.status = 'open'; q.deadline = Date.now() + this.settings.questionSeconds * 1000;
    if (opener) this.note(`${opener.name} открыл кнопки для всех. Можно отвечать!`);
  }
  tryPlayerOpen() {
    const q = this.question;
    if (this.paused || this.settings.buzzControl !== 'players' || this.phase !== 'question' || q.status !== 'reading') return;
    const opener = q.openRequests.map(id => this.members.get(id)).find(p => p && this.canAnswer(p) && q.loaded.includes(p.id));
    if (opener && (!this.settings.waitForLoad || this.allLoaded)) this.openButtons({ opener });
  }
  selectQuestion(id) {
    const theme = this.round.themes.find(t => t.questions.some(v => v.id === id));
    const item = theme?.questions.find(v => v.id === id);
    assert(item && !this.used.has(item.id), 'Этот вопрос недоступен.');
    this.used.add(item.id); this.phase = 'question'; this.lastJudgement = null;
    this.question = { id: item.id, theme: theme.name, status: 'reading', deadline: null, buzzerId: null, attempts: [], passed: [], riskPlayers: [], loaded: [], loadErrors: [], openRequests: [], openedBy: null, submitted: '', answerTimedOut: false, outcome: null };
    this.boardUntil = null;
    if (this.settings.bot) this.question.deadline = Date.now() + (this.settings.waitForLoad ? 12000 : 1500);
    this.note(`${theme.name} за ${item.price}.`);
  }
  startBlitz() {
    const queue = this.pack.rounds.flatMap((r, roundIndex) => r.themes.flatMap(t => t.questions.map(q => ({ roundIndex, id: q.id }))));
    for (let i = queue.length - 1; i > 0; i--) { const j = randomInt(i + 1); [queue[i], queue[j]] = [queue[j], queue[i]]; }
    this.blitzQueue = queue.slice(0, this.settings.blitzQuestions); this.blitzIndex = 0;
    assert(this.blitzQueue.length > 0, 'В пакете нет вопросов.');
    this.roundIndex = this.blitzQueue[0].roundIndex; this.selectQuestion(this.blitzQueue[0].id);
  }
  revealIfEveryoneDone() {
    const q = this.question;
    if (this.phase !== 'question' || !q.passed.length || q.status === 'answering' || this.players.some(p => this.canAnswer(p))) return false;
    this.reveal(); q.closeReason = 'everyoneDone';
    this.note('Все доступные игроки ответили или выбрали «Пас». Показан правильный ответ.');
    return true;
  }
  judge(correct) {
    const q = this.question;
    const player = this.members.get(q.buzzerId); assert(player, 'Игрок вышел. Откройте ответ.');
    const price = this.currentItem.price * (q.riskPlayers.includes(player.id) ? 2 : 1);
    const delta = correct ? price : this.settings.negative ? -price : 0;
    if (!this.settings.bot) this.lastJudgement = { question: structuredClone(q), playerId: player.id, score: player.score, chooserId: this.chooserId };
    player.score += delta;
    this.note(`${player.name}: ${correct ? 'верно' : 'неверно'} (${delta >= 0 ? '+' : ''}${delta}).`);
    q.deadline = null;
    if (correct) { q.outcome = { name: player.name, correct: true, delta }; this.chooserId = player.id; this.reveal(); }
    else {
      q.buzzerId = null; q.submitted = ''; q.answerTimedOut = false;
      const eligible = this.players.some(p => this.canAnswer(p));
      q.status = eligible && q.remainingQuestion > 0 ? 'open' : 'timeup';
      if (q.status === 'open') q.deadline = Date.now() + q.remainingQuestion;
      if (this.settings.bot && q.status === 'timeup') this.reveal();
      else this.revealIfEveryoneDone();
    }
  }
  reveal() {
    this.phase = 'reveal';
    this.question.deadline = this.settings.bot ? Date.now() + 7000 : null;
  }
  advanceBlitz() {
    if (this.blitzIndex + 1 >= this.blitzQueue.length) { this.phase = 'finished'; this.note('Блиц завершён. Спасибо за игру!'); }
    else { this.blitzIndex++; const next = this.blitzQueue[this.blitzIndex]; this.roundIndex = next.roundIndex; this.selectQuestion(next.id); }
  }
  botBoard(now) {
    this.question = null;
    while (this.round && !this.round.themes.some(t => t.questions.some(q => !this.used.has(q.id)))) {
      if (this.roundIndex + 1 >= this.pack.rounds.length) {
        this.phase = 'finished'; this.note('Игра завершена. Спасибо за вечер!'); return;
      }
      this.roundIndex++; this.note(`Начался ${this.round.name}.`);
    }
    this.phase = 'board';
    this.boardUntil = now + 20000;
    if (!this.members.get(this.chooserId)?.sockets.size)
      this.chooserId = this.players.find(p => p.sockets.size)?.id || this.hostId;
  }
  botTick(now) {
    const q = this.question;
    if (this.phase === 'board' && this.boardUntil != null && now >= this.boardUntil) {
      const choices = this.round.themes.flatMap(t => t.questions).filter(v => !this.used.has(v.id));
      this.selectQuestion(choices[randomInt(choices.length)].id); return true;
    }
    if (!q || !['question','reveal'].includes(this.phase)) return false;
    const due = q.deadline != null && now >= q.deadline;
    if (this.phase === 'reveal') {
      if (!due) return false;
      q.deadline = null;
      if (this.settings.mode === 'blitz') this.advanceBlitz();
      else this.botBoard(now);
    } else if (q.status === 'reading') {
      if (!due) return false;
      if (!variants(this.currentItem).length || this.currentItem.content.every(c => c.type === 'notice')) {
        q.closeReason = 'ungradable'; this.note('Бот пропустил вопрос без текста ответа или условия.'); this.reveal();
      } else {
        this.openButtons({force: !this.allLoaded});
        q.openedBy = null;
      }
    } else if (!due) return false;
    else if (q.status === 'answering') {
      this.note('Время ответа истекло.'); this.judge(false);
    } else { this.note('Время на вопрос истекло.'); this.reveal(); }
    return true;
  }
  tick(now = Date.now()) {
    if (this.settings.bot) return !this.paused && this.botTick(now);
    const q = this.question;
    if (this.paused || this.phase !== 'question' || !q?.deadline || now < q.deadline) return false;
    q.deadline = null;
    if (q.status === 'answering') {
      q.answerTimedOut = true;
      this.note(`Время ответа игрока ${this.members.get(q.buzzerId)?.name || ''} истекло. Ведущий оценивает ответ.`);
    } else { q.status = 'timeup'; this.note('Время на вопрос истекло.'); }
    return true;
  }
  action(member, action, data = {}) {
    assert(this.members.has(member.id), 'Вы больше не в комнате.');
    this.lastActivity = Date.now(); this.tick();
    const host = member.role === 'host';
    const hostOnly = ['start', 'setBuzzControl', 'openBuzz', 'judge', 'undoJudge', 'reveal', 'board', 'nextRound', 'nextQuestion', 'finish', 'pause', 'score', 'kick', 'reset', 'chooser', 'extend'];
    const organizer = member.id === this.hostId && ['start', 'pause', 'finish', 'reset', 'kick'].includes(action);
    if (hostOnly.includes(action)) assert(host || organizer, 'Это действие доступно только ведущему.');
    if (this.paused && !['pause', 'chat', 'score', 'kick', 'finish', 'questionLoaded'].includes(action)) throw new Error('Игра на паузе.');
    const q = this.question;
    if (action !== 'questionLoaded' && data.questionId != null) assert(q?.id === data.questionId, 'Этот вопрос уже завершён.');
    switch (action) {
      case 'ready': assert(member.role === 'player' && this.phase === 'lobby', 'Сейчас нельзя изменить готовность.'); member.ready = !member.ready; break;
      case 'setBuzzControl':
        assert(this.phase === 'lobby' && ['host', 'players'].includes(data.value), 'Настройку можно менять только в лобби.');
        this.settings.buzzControl = data.value; this.note(`Кнопки открывает: ${data.value === 'players' ? 'первый готовый игрок' : 'ведущий'}.`); break;
      case 'chat': {
        const message = clean(data.text, 500); assert(message, 'Введите сообщение.');
        this.chat.push({ id: randomUUID(), name: member.name, role: member.role, text: message, at: Date.now() }); this.chat = this.chat.slice(-100); break;
      }
      case 'start':
        assert(this.phase === 'lobby', 'Игра уже началась.');
        this.phase = 'board'; this.chooserId = this.players.find(p => p.sockets.size)?.id || null; this.note('Игра началась. Удачи всем!');
        if (this.settings.mode === 'blitz') this.startBlitz();
        else if (this.settings.bot) this.botBoard(Date.now());
        break;
      case 'select': {
        assert(this.phase === 'board', 'Дождитесь таблицы вопросов.');
        assert(this.settings.mode !== 'blitz', 'В блице вопросы выбираются автоматически.');
        assert(host || (member.role === 'player' && member.id === this.chooserId), 'Вопрос выбирает ведущий или игрок, чей сейчас ход.');
        this.selectQuestion(data.id); break;
      }
      case 'questionLoaded':
        assert(member.role === 'player', 'Готовность подтверждают игроки.');
        if (this.phase !== 'question' || data.questionId !== q?.id) break;
        assert(typeof data.ok === 'boolean', 'Не указан статус загрузки.');
        q.loaded = q.loaded.filter(id => id !== member.id); q.loadErrors = q.loadErrors.filter(id => id !== member.id);
        (data.ok ? q.loaded : q.loadErrors).push(member.id);
        if (this.settings.bot && this.settings.waitForLoad && !this.paused && q.status === 'reading' && this.allLoaded)
          q.deadline = Math.min(q.deadline, Date.now() + 1500);
        this.tryPlayerOpen(); break;
      case 'requestBuzz':
        assert(member.role === 'player' && this.settings.buzzControl === 'players' && this.phase === 'question', 'Сейчас игроки не открывают кнопки.');
        if (q.status !== 'reading') break; // Two ready clicks must never reset an already running timer.
        assert(this.canAnswer(member) && q.loaded.includes(member.id), 'Сначала загрузите вопрос. После паса открывать кнопки нельзя.');
        if (!q.openRequests.includes(member.id)) { q.openRequests.push(member.id); this.note(`${member.name} готов открыть кнопки.`); }
        this.tryPlayerOpen(); break;
      case 'openBuzz':
        this.openButtons({ force: data.force === true }); break;
      case 'risk':
        assert(this.settings.mode === 'risk' && member.role === 'player' && this.phase === 'question' && ['reading', 'open', 'answering'].includes(q.status) && this.canAnswer(member), 'Сейчас нельзя изменить риск.');
        assert(typeof data.enabled === 'boolean', 'Не указано состояние риска.');
        q.riskPlayers = q.riskPlayers.filter(id => id !== member.id);
        if (data.enabled) q.riskPlayers.push(member.id); break;
      case 'buzz':
        assert(member.role === 'player' && this.phase === 'question' && q.status === 'open', 'Сейчас нельзя нажать кнопку.');
        assert(!q.attempts.includes(member.id), 'Вы уже отвечали на этот вопрос.');
        assert(!q.passed.includes(member.id), 'Вы уже выбрали «Пас» на этот вопрос.');
        assert(!this.settings.waitForLoad || q.forceOpened || q.loaded.includes(member.id), 'Сначала дождитесь загрузки вопроса.');
        this.lastJudgement = null;
        q.remainingQuestion = Math.max(0, q.deadline - Date.now());
        q.status = 'answering'; q.buzzerId = member.id; q.submitted = ''; q.answerTimedOut = false;
        q.deadline = Date.now() + this.settings.answerSeconds * 1000;
        q.attempts.push(member.id); this.note(`${member.name} нажал кнопку первым.`); break;
      case 'pass':
        assert(member.role === 'player' && this.phase === 'question' && ['reading', 'open', 'answering'].includes(q.status), 'Сейчас нельзя пропустить вопрос.');
        assert(q.buzzerId !== member.id, 'Вы уже нажали кнопку ответа. Дождитесь оценки ведущего.');
        assert(!q.attempts.includes(member.id) && !q.passed.includes(member.id), 'Вы уже ответили или выбрали «Пас».');
        this.lastJudgement = null;
        q.passed.push(member.id); this.note(`${member.name}: пас — без штрафа.`);
        this.revealIfEveryoneDone(); this.tryPlayerOpen(); break;
      case 'answer':
        assert(this.phase === 'question' && q.status === 'answering' && q.buzzerId === member.id && !q.answerTimedOut, 'Сейчас отвечает другой игрок или время истекло.');
        assert(!q.submitted, 'Ответ уже отправлен. Дождитесь оценки ведущего.');
        q.submitted = clean(data.text, 500); assert(q.submitted, 'Введите ответ.'); q.deadline = null; if (this.settings.bot) this.judge(matches(this.currentItem, q.submitted));
        else this.note(`${member.name} отправил ответ ведущему.`);
        break;
      case 'judge': {
        assert(this.phase === 'question' && q.status === 'answering' && q.buzzerId, 'Нет ответа для оценки.');
        assert(typeof data.correct === 'boolean', 'Не указана оценка ответа.');
        this.judge(data.correct);
        break;
      }
      case 'undoJudge': {
        const previous = this.lastJudgement;
        assert(previous && q?.id === previous.question.id && ['question', 'reveal'].includes(this.phase), 'Нет оценки, которую сейчас можно отменить.');
        const player = this.members.get(previous.playerId); assert(player, 'Игрок уже покинул комнату.');
        player.score = previous.score; this.chooserId = previous.chooserId;
        this.question = structuredClone(previous.question); this.phase = 'question'; this.lastJudgement = null;
        if (this.question.deadline) this.question.deadline = Date.now() + this.settings.answerSeconds * 1000;
        this.note(`Ведущий отменил оценку ответа ${player.name}. Очки восстановлены.`); break;
      }
      case 'reveal': assert(this.phase === 'question', 'Нет активного вопроса.'); this.lastJudgement = null; this.phase = 'reveal'; q.deadline = null; this.note('Показан правильный ответ.'); break;
      case 'board': assert(this.phase === 'reveal' && this.settings.mode !== 'blitz', 'Сначала покажите ответ. В блице используйте следующий вопрос.'); this.lastJudgement = null; this.phase = 'board'; this.question = null; break;
      case 'nextQuestion':
        assert(this.settings.mode === 'blitz' && this.phase === 'reveal', 'Сначала раскройте ответ в блице.');
        this.lastJudgement = null;
        this.advanceBlitz();
        break;
      case 'nextRound':
        assert(this.phase === 'board', 'Сначала вернитесь к таблице.');
        assert(this.roundIndex + 1 < this.pack.rounds.length, 'Это последний раунд.');
        this.roundIndex++; this.note(`Начался ${this.round.name}.`); break;
      case 'requestTime':
        assert(this.settings.bot && this.phase === 'question' && q.status === 'open' && data.questionId === q.id && this.canAnswer(member), 'Сейчас нельзя запросить время.');
        if (!q.extraBy) {
          q.extraBy = member.id;
          q.deadline += 15000;
          this.note(`${member.name} попросил больше времени. Бот добавил 15 секунд всем.`);
        }
        break;
      case 'extend':
        assert(this.phase === 'question' && ['open', 'timeup'].includes(q.status), 'Нельзя продлить этот этап.');
        q.status = 'open'; q.deadline = Math.max(Date.now(), q.deadline || 0) + 15000; break;
      case 'pause': assert(['board', 'question', 'reveal'].includes(this.phase), 'Сейчас нельзя поставить паузу.'); if (this.paused) this.resume(); else this.pause(); break;
      case 'score': {
        const player = this.members.get(data.id); const value = Number(data.score);
        assert(player?.role === 'player' && Number.isSafeInteger(value) && Math.abs(value) <= 10000000, 'Введите целое число очков от −10 000 000 до 10 000 000.');
        this.lastJudgement = null;
        this.note(`Ведущий изменил счёт ${player.name}: ${player.score} → ${value}.`); player.score = value; break;
      }
      case 'chooser': assert(this.members.get(data.id)?.role === 'player', 'Игрок не найден.'); this.chooserId = data.id; break;
      case 'kick': {
        assert(data.id !== this.hostId && this.members.has(data.id), 'Нельзя удалить ведущего.');
        assert(q?.buzzerId !== data.id || this.phase !== 'question', 'Сначала оцените ответ этого игрока.');
        this.lastJudgement = null;
        this.note(`${this.members.get(data.id).name} удалён из комнаты.`); this.members.delete(data.id); if (this.chooserId === data.id) this.chooserId = this.settings.bot ? this.hostId : null; this.revealIfEveryoneDone(); this.tryPlayerOpen(); break;
      }
      case 'finish': assert(this.phase !== 'lobby' && this.phase !== 'finished', 'Игра ещё не началась или уже завершена.'); this.phase = 'finished'; this.paused = false; if (q) q.deadline = null; this.note('Игра завершена. Спасибо за вечер!'); break;
      case 'reset':
        assert(this.phase === 'finished', 'Сначала завершите игру.');
        this.boardLeft = this.boardUntil = null; this.phase = 'lobby'; this.roundIndex = 0; this.used.clear(); this.question = null; this.paused = false; this.chooserId = null; this.lastJudgement = null;
        this.blitzQueue = []; this.blitzIndex = 0;
        this.players.forEach(p => { p.score = 0; p.ready = false; }); this.note('Новая игра. Снова собираемся!'); break;
      default: throw new Error('Неизвестное действие.');
    }
  }
  get currentItem() { return this.question ? this.round.themes.flatMap(t => t.questions).find(q => q.id === this.question.id) : null; }
  view(member) {
    const host = member.role === 'host';
    const q = this.question; const item = this.currentItem;
    return {
      id: this.id, name: this.name, phase: this.phase, paused: this.paused, locked: !!this.passwordHash,
      me: { owner: member.id === this.hostId, id: member.id, name: member.name, role: member.role },
      settings: this.settings, pack: packageSummary(this.pack), roundIndex: this.roundIndex, roundsTotal: this.pack.rounds.length,
      ...(this.settings.mode === 'blitz' ? { progress: { current: this.blitzIndex + 1, total: this.blitzQueue.length || Math.min(this.settings.blitzQuestions, this.pack.rounds.flatMap(r => r.themes.flatMap(t => t.questions)).length) } } : {}),
      round: { name: this.round.name, themes: this.round.themes.map(t => ({ id: t.id, name: t.name, questions: t.questions.map(v => ({ id: v.id, price: v.price, used: this.used.has(v.id) })) })) },
      members: [...this.members.values()].map(p => ({ id: p.id, name: p.name, role: p.role, score: p.score, ready: p.ready, connected: !!p.sockets.size })),
      chooserId: this.settings.mode === 'blitz' ? null : this.chooserId, chat: this.chat, log: this.log, serverNow: Date.now(),
      ...(host ? { canUndoJudge: !!this.lastJudgement && this.lastJudgement.question.id === q?.id && ['question', 'reveal'].includes(this.phase) } : {}),
      question: q ? {
        ...q, content: item.content.filter(c => host || c.placement !== 'replic'), price: item.price, type: item.type,
        submitted: host || q.buzzerId === member.id ? q.submitted : '',
        ...(host || this.phase === 'reveal' || this.phase === 'finished' ? { answers: item.answers, answerContent: item.answerContent, comments: item.comments } : {}),
        ...(host ? { hostComments: item.hostComments } : {})
      } : null
    };
  }
}
