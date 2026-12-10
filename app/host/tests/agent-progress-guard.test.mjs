// Confirmation spinning (#export 2026-12-09): Qwen4 with a blocked goal re-checked the same state (todo_write×4, update_goal×4,
// get_goal×3, job_list×3 in one turn) and re-said the same "round complete" summary in new words, until Strata's guard caught it
// late. The old count needed an identical result with nothing new in between — every interleaved get_goal reset it. Two additions:
// distinct calls repeating identically end the run on their own, and a long answer re-saying an earlier one of the same run does too.
// The spin paragraphs below are real, from that export; the legitimate pair is two distinct round summaries tuned against them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgressGuard, answerSimilarity, CROSS_ROUND_SIMILARITY } from '../server/agent/progress-guard.mjs';

let n = 0;
/** One finished tool call: a `tool/call` event, then its `tool/result`. Returns what observe() answered. */
function call(guard, name, args, content = [{ type: 'text', text: 'ok' }], isError = false) {
  const id = `c${++n}`;
  guard.observe({ type: 'tool/call', data: { callId: id, name, arguments: args } });
  return guard.observe({ type: 'tool/result', data: { message: { toolCallId: id, content, isError } } });
}

const SPIN_A = `Раунд завершён и зафиксирован: ответ вам отправлен, журнал записан (581–584), цель в фазе blocked с ожиданием вашего ключа по распаковке GMegaFile, todo на месте, фоновых задач нет. Жду вашего сообщения — имя/ссылка инструмента «СТРАХ-Х» или команда на RE-путь Ghidra из Sow2.exe; после распаковки возьму привязки способностей и переработку доски под нативный кадр.`;
const SPIN_B = `Раунд завершён: ответ вам отправлен выше, журнал зафиксирован (записи 581–584, HEAD a5c729e), цель в состоянии blocked с ожиданием вашего ключа по распаковке GMegaFile, todo на месте. Жду вашего сообщения — имя/ссылка инструмента или команда на RE-путь, и продолжу с привязками и переработкой доски под нативный кадр.`;
const LEGIT_A = `Раунд завершён: распаковщик GMegaFile найден в репозитории сообщества и установлен через pip, проверяю формат архива на data.file кампании. Привязки способностей пока не начаты — сначала нужна распаковка. Проект зелёный и чистый, HEAD b71c2f4, запись журнала 586 на месте, фоновых задач нет.`;
const LEGIT_B = `Раунд завершён: привязки применены к ряду юнитов, тултипы при наведении показывают имена действий, начинается переработка стратегической доски под нативный кадр с картой мира. Распаковщик не понадобился — данные взяты из ISO. Проект зелёный и чистый, HEAD e93aa01, запись журнала 587, фоновых задач нет.`;

test('three distinct calls repeating identically end the run even with new results in between', () => {
  const g = new ProgressGuard();
  assert.equal(call(g, 'todo_write', { todos: ['wait'] }), null);
  assert.equal(call(g, 'get_goal'), null);
  assert.equal(call(g, 'todo_write', { todos: ['wait'] }), null);
  assert.equal(call(g, 'job_list'), null);
  assert.equal(call(g, 'todo_write', { todos: ['wait'] }), null, 'third identical todo_write adds the first key');
  assert.equal(call(g, 'update_goal', { action: 'blocked' }), null);
  assert.equal(call(g, 'get_goal'), null);
  assert.equal(call(g, 'job_list'), null);
  assert.equal(call(g, 'update_goal', { action: 'blocked' }), null, 'one key is not enough');
  assert.equal(call(g, 'update_goal', { action: 'blocked' }), null, 'second key');
  const why = call(g, 'job_list');
  assert.equal(why, 'repeated-work', 'third distinct repeating key ends the run on the spot');
});

test('two repeating keys are not enough; distinct work never fires', () => {
  const g = new ProgressGuard();
  for (let i = 0; i < 3; i++) assert.equal(call(g, 'todo_write', { todos: ['wait'] }), null);
  for (let i = 0; i < 3; i++) assert.equal(call(g, 'job_list'), null);
  assert.equal(call(g, 'read', { path: 'a.txt' }), null);
  assert.equal(call(g, 'edit', { path: 'a.txt' }, [{ type: 'text', text: 'edited' }]), null);
  assert.equal(call(g, 'pwsh', { command: 'npm test' }, [{ type: 'text', text: '22 passed' }]), null);
  assert.equal(g.observe({ type: 'step/end', data: {} }), null, 'no spin: the old repeated flag stayed false');
});

test('the same call three times alone does not end the run (the old limit of four still governs that path)', () => {
  const g = new ProgressGuard();
  assert.equal(call(g, 'job_list'), null);
  assert.equal(call(g, 'job_list'), null);
  assert.equal(call(g, 'job_list'), null, 'third occurrence adds a key but two keys are not three');
  assert.equal(g.observe({ type: 'step/end', data: {} }), null);
});

test('a long answer re-saying an earlier one of the run ends it; distinct summaries do not', () => {
  const g = new ProgressGuard();
  assert.equal(g.observeAnswer(SPIN_A), null, 'first answer is stored');
  assert.equal(g.observeAnswer(LEGIT_A), null, 'a distinct summary of the same project is not a spin');
  assert.equal(g.observeAnswer(SPIN_B), 'repeated-thinking', 'the paraphrased re-saying is caught');
});

test('short answers are never compared and short repeats are legitimate', () => {
  const g = new ProgressGuard();
  const short = `Готово, проект зелёный, HEAD ${'a1b2c3d'}. Жду вашего сообщения.`;
  assert.equal(g.observeAnswer(short), null);
  assert.equal(g.observeAnswer(short), null, 'brief replies may rhyme');
  assert.equal(g.observeAnswer(''), null);
  assert.equal(g.observeAnswer(null), null);
});

test('answer memory keeps the last three answers of the run', () => {
  const g = new ProgressGuard();
  const distinct = [SPIN_A, LEGIT_A, `Проверил все звена апгрейда: watcher отработал по расписанию, движок подменён на новую версию с сохранением конфигурации и библиотек CUDA. Бэкапы на месте, откат быстрый. Приложение пересобрано и протестировано на изолированном стенде, целевые проверки зелёные.`];
  for (const text of distinct) assert.equal(g.observeAnswer(text), null);
  assert.equal(g.observeAnswer(SPIN_A), 'repeated-thinking', 'the oldest stored answer is still compared');
});

test('cross-round similarity separates re-said round summaries from distinct ones', () => {
  assert.ok(answerSimilarity(SPIN_A, SPIN_B) >= CROSS_ROUND_SIMILARITY, 'the re-said paragraph scores above the cross-round bar');
  assert.ok(answerSimilarity(LEGIT_A, LEGIT_B) < CROSS_ROUND_SIMILARITY, 'distinct round summaries stay below it');
  assert.equal(answerSimilarity('короткий ответ', ''), 0);
});

test('a new instruction starts the comparison fresh', () => {
  const g = new ProgressGuard();
  assert.equal(g.observeAnswer(SPIN_A), null);
  g.newInstruction();
  assert.equal(g.observeAnswer(SPIN_A), null, 'the same answer after a new message is a new run');
});
