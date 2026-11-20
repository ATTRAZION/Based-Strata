/**
 * The subagent panel's "Clear finished" button: which rows a chat may drop, and which must stay.
 *
 * The panel's rows are merged into the chat by `updateAgent` and never removed by anything else, so a long chat
 * carries every helper it ever started. The clear action drops the rows that can no longer change and keeps the
 * ones the person can still act on: a helper that works or waits, and a failed one, whose log opens from its row.
 * A cleared helper that speaks again returns by itself, because `updateAgent` takes any frame newer than the row's
 * own time (the same rule a reloaded page uses, #4218).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { clearFinishedRows, finishedRows, runningAgents, settleAgents, updateAgent } from '../src/lib/agents.ts';

const row = (id, status, updatedAt = 1000) => ({ id, name: id, description: '', status, durationMs: 0, tokens: 0, updatedAt });
const panel = () => [row('done', 'completed'), row('stopped', 'cancelled'), row('broke', 'failed'), row('live', 'working'), row('waiting', 'queued')];

test('the clear drops finished rows and keeps the ones still usable', () => {
  const rows = panel();
  assert.deepEqual(clearFinishedRows(rows).map(a => a.id), ['broke', 'live', 'waiting']);
  assert.deepEqual(finishedRows(rows).map(a => a.id), ['done', 'stopped'], 'the button is offered over exactly these rows');
  assert.equal(runningAgents(clearFinishedRows(rows)), 1, 'the live count in the panel header is untouched');
});

test('nothing to clear leaves the list as it was', () => {
  const rows = [row('live', 'working'), row('broke', 'failed')];
  assert.equal(clearFinishedRows(rows), rows, 'same array when there is nothing finished to drop');
  assert.equal(clearFinishedRows(undefined), undefined, 'a chat with no helpers at all');
});

test('a cleared helper that speaks again comes back', () => {
  const cleared = clearFinishedRows(panel());
  const back = updateAgent(cleared, { id: 'done', status: 'completed', tokens: 12, updatedAt: 5000 });
  assert.ok(back.some(a => a.id === 'done'), 'a newer frame re-adds the row, so clearing cannot hide a live helper');
});

test('a row a closed page left "working" is stopped, not dropped, and can be cleared after', () => {
  const settled = settleAgents([row('ghost', 'working'), row('done', 'completed')]);
  assert.equal(settled.find(a => a.id === 'ghost').status, 'cancelled', 'the old row reads as stopped first');
  assert.deepEqual(clearFinishedRows(settled), [], 'then the clear takes both of them away');
});
