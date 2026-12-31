// Per-run encounter state: waves -> intro -> boss -> cleared. A new run = a new encounter.
export function createEncounter(minionIds, introSeconds = 2.5) {
  const alive = new Set(minionIds);
  const total = alive.size;
  let state = 'waves', t = introSeconds;
  return {
    get state() { return state; },
    get remaining() { return alive.size; },
    get total() { return total; },
    /** Returns true only for the kill that clears the last monster. */
    kill(id) {
      if (!alive.delete(id) || alive.size || state !== 'waves') return false;
      state = 'intro';
      return true;
    },
    /** Returns true exactly once: when the boss must be spawned. */
    step(dt) {
      if (state !== 'intro' || (t -= dt) > 0) return false;
      state = 'boss';
      return true;
    },
    bossDefeated() { if (state === 'boss') state = 'cleared'; },
  };
}
