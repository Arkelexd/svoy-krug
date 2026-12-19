import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/game.js';
import { makeDemo } from '../server/demo.js';
import { matches } from '../server/bot.js';

function setup(opts={}) {
  const r = new Room({bot:true,pack:makeDemo(), ...opts});
  const a=r.host, b=r.join({name:'Анна'}), c=r.join({name:'Иван',role:'spectator'});
  for(const p of [a,b,c]) r.connect(p,p.id);
  r.action(a,'start');
  if(r.phase==='board') r.action(a,'select',{id:'r0t0q0'});
  return {r,a,b,c};
}
test('owner is a player without answers or judge privileges',()=>{
  const {r,a,b}=setup();
  assert.equal(r.players.length,2);
  assert.equal(r.view(a).question.answers,undefined);
  for(const cmd of ['judge','openBuzz','reveal','score','extend']) assert.throws(()=>r.action(a,cmd));
  assert.throws(()=>r.action(b,'finish'));
  r.tick(r.question.deadline);
  r.action(a,'buzz'); r.action(a,'answer',{text:'не знаю'});
  assert.equal(a.score,-100);assert.equal(r.question.status,'open');
  r.action(b,'buzz');r.action(b,'answer',{text:'  «ГАРРИ   Поттер»! '});
  assert.equal(b.score,100);assert.equal(r.phase,'reveal');
  r.tick(r.question.deadline);assert.equal(r.chooserId,b.id);
  r.disconnect(b,b.id);assert.equal(r.chooserId,a.id);
  r.tick(r.boardUntil);assert.equal(r.phase,'question');
});
test('one shared extension per question, including simultaneous requests and pause',()=>{
  const {r,a,b,c}=setup({waitForLoad:true});
  const arg={questionId:r.question.id};
  const ask=p=>r.action(p,'requestTime',arg);
  assert.throws(()=>ask(a));
  for(const p of [a,b])r.action(p,'questionLoaded',{...arg,ok:true});
  r.tick(r.question.deadline);
  assert.throws(()=>ask(c));assert.throws(()=>r.action(a,'requestTime',{questionId:'stale'}));
  const before=r.question.deadline;
  ask(b);ask(a);assert.equal(r.question.deadline,before+15000);
  assert.equal(r.view(a).question.extraBy,b.id);
  r.action(a,'pause');assert.throws(()=>ask(b));r.action(a,'pause');
  r.action(a,'buzz');assert.throws(()=>ask(b));r.tick(r.question.deadline);
  assert.equal(a.score,-100);const remaining=r.question.deadline;ask(b);
  assert.equal(remaining,r.question.deadline);
  r.action(b,'pass');assert.equal(r.phase,'reveal');
  r.tick(r.question.deadline);r.tick(r.boardUntil);r.tick(r.question.deadline);
  r.action(a,'pass');arg.questionId=r.question.id;assert.throws(()=>ask(a));ask(b);
  r.tick(r.question.deadline);assert.equal(r.phase,'reveal');
});
test('blitz advances after timeout and finishes, ungradable item costs nothing',()=>{
  const {r,a}=setup({mode:'blitz',blitzQuestions:5});
  r.currentItem.answers=[];r.tick(r.question.deadline);
  assert.equal(r.question.closeReason,'ungradable');assert.equal(a.score,0);
  for(let n=0;n<20 && r.phase!=='finished';n++)r.tick(r.question.deadline);
  assert.equal(r.phase,'finished');r.action(a,'reset');assert.equal(r.phase,'lobby');
});
test('risk, automatic rounds and end of pack',()=>{
  const pack=makeDemo();
  for(const round of pack.rounds){round.themes.length=1;round.themes[0].questions.length=1;}
  const {r,a,b}=setup({mode:'risk',pack});
  r.tick(r.question.deadline);r.action(a,'risk',{enabled:true});r.action(a,'buzz');
  r.action(a,'answer',{text:'Гарри Поттер'});assert.equal(a.score,200);
  r.tick(r.question.deadline);assert.equal(r.roundIndex,1);
  while(r.phase==='board'){r.tick(r.boardUntil);r.action(a,'pass');r.action(b,'pass');r.tick(r.question.deadline);}
  assert.equal(r.phase,'finished');
});
test('only full variants match, including ё, decimals and signs',()=>{
  const item={answers:['Ёлка','Ель','-1,5','C++']};
  for(const text of ['елка','ель','−1.5','c++'])assert.ok(matches(item,text));
  for(const text of ['ёл','1.5','C','15'])assert.ok(!matches(item,text));
});
