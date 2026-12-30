import { afterEach, describe, expect, test } from '@jest/globals';
import { ConfirmationEngine } from '../../src/service-management/ConfirmationEngine.js';

describe('ConfirmationEngine and the terminal', () => {
  const engines = [];
  const create = options => {
    const engine = new ConfirmationEngine(options);
    engines.push(engine);
    return engine;
  };
  afterEach(() => engines.splice(0).forEach(engine => engine.close()));

  test('does not listen to the terminal until it asks something', () => {
    // A listener keeps the process alive: `clodo-service validate` never ended
    const before = process.stdin.listenerCount('end');
    const engine = create({ interactive: true });
    expect(process.stdin.listenerCount('end')).toBe(before);
    expect(engine.rl).not.toBeNull();
    expect(process.stdin.listenerCount('end')).toBeGreaterThan(before);
  });

  test('reuses one interface, and can ask again after close', () => {
    const engine = create({ interactive: true });
    const first = engine.rl;
    expect(engine.rl).toBe(first);
    engine.close();
    expect(engine.rl).not.toBe(first);
  });

  test('never opens one when not interactive', () => {
    expect(create({ interactive: false }).rl).toBeNull();
  });
});
