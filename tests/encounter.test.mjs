import test from 'node:test';
import assert from 'node:assert';
import { createEncounter } from '../src/dungeon/encounter.js';

test('boss waits for every monster and spawns once', () => {
  const e = createEncounter(['a', 'b'], 1);
  assert.equal(e.kill('a'), false);
  assert.equal(e.kill('a'), false);
  assert.equal(e.step(9), false);
  assert.equal(e.kill('b'), true);
  assert.equal(e.kill('b'), false);
  assert.equal(e.step(0.5), false);
  assert.equal(e.step(0.6), true);
  assert.equal(e.step(9), false);
  e.bossDefeated();
  assert.equal(e.state, 'cleared');
});
