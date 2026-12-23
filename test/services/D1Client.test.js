/**
 * D1Client, and the schema registry's import-time behaviour.
 *
 * Two defects found by installing the packaged tarball into a fresh project and
 * running the Worker it produced:
 *
 *   1. GenericDataService calls d1Client.all/first/run/generateId/
 *      getCurrentTimestamp. Nothing in the package implemented that interface
 *      and nothing documented it, so `new GenericDataService(env.DB, 'users')`
 *      threw: a raw D1 binding has prepare/batch/exec and none of the five.
 *
 *   2. Importing SchemaManager.js registered five models from one particular
 *      application -- users, magic_links, tokens, files, logs -- into the
 *      shared singleton, at module scope. Every consumer inherited a
 *      magic-link auth table, and a consumer declaring their own `users`
 *      collided with it silently.
 *
 * NOTE on the singleton: `schemaManager` is module-scope state and jest runs
 * with maxWorkers: 1, so registering into it here would change the registry for
 * every later test file (AGENTS.md trap 4). The opt-in path is therefore
 * exercised on a fresh `new SchemaManager()`, and the singleton is only read.
 */

import { describe, test, expect, beforeEach } from '@jest/globals';

import { SchemaManager, schemaManager } from '../../src/schema/SchemaManager.js';
import { registerLegacyModels } from '../../src/schema/legacy-models.js';
import { D1Client } from '../../src/services/D1Client.js';
import { GenericDataService } from '../../src/services/GenericDataService.js';

const LEGACY = ['users', 'magic_links', 'tokens', 'files', 'logs'];

/** A D1 binding mock that records the SQL and bound parameters it is given. */
function mockD1() {
  const calls = [];
  const rows = [];
  const statement = (sql, params = []) => ({
    bind: (...p) => statement(sql, p),
    all: async () => { calls.push({ sql, params, via: 'all' }); return { results: rows, success: true }; },
    first: async () => { calls.push({ sql, params, via: 'first' }); return rows[0] ?? null; },
    run: async () => { calls.push({ sql, params, via: 'run' }); return { success: true, meta: { changes: 1 } }; }
  });
  return {
    calls,
    rows,
    prepare: (sql) => statement(sql),
    batch: async (statements) => { calls.push({ via: 'batch', n: statements.length }); return []; }
  };
}

describe('the schema registry does no work at import time', () => {
  test('importing SchemaManager registers no models', () => {
    // Read-only: whatever a previous file in this run registered is not this
    // module's doing, so assert on the absence of the five specifically.
    const registered = [...schemaManager.getAllModels().keys()];
    for (const name of LEGACY) {
      expect(registered).not.toContain(name);
    }
  });

  test('a fresh SchemaManager starts empty', () => {
    expect(new SchemaManager().getAllModels().size).toBe(0);
  });

  test('no application table leaks through the module', () => {
    // magic_links is the clearest tell: it is nobody's generic schema.
    expect(schemaManager.hasModel('magic_links')).toBe(false);
  });
});

describe('registerLegacyModels restores the old behaviour explicitly', () => {
  test('registers exactly the five, on a manager the caller owns', () => {
    const manager = new SchemaManager();
    const names = registerLegacyModels(manager);

    expect(names.sort()).toEqual([...LEGACY].sort());
    expect(manager.getAllModels().size).toBe(5);
    for (const name of LEGACY) expect(manager.hasModel(name)).toBe(true);
  });

  test('preserves the original column definitions', () => {
    const manager = new SchemaManager();
    registerLegacyModels(manager);

    expect(Object.keys(manager.getModel('magic_links').columns)).toEqual(
      ['id', 'token', 'user_id', 'email', 'expires_at', 'used', 'created_at']
    );
    expect(manager.getModel('users').columns.is_email_verified).toBeDefined();
    expect(manager.getModel('magic_links').relationships.user.model).toBe('users');
  });

  test('rejects something that is not a SchemaManager', () => {
    expect(() => registerLegacyModels({})).toThrow(TypeError);
    expect(() => registerLegacyModels(null)).toThrow(TypeError);
  });
});

describe('D1Client', () => {
  let db;

  beforeEach(() => { db = mockD1(); });

  test('rejects anything that is not a D1 binding', () => {
    expect(() => new D1Client(undefined)).toThrow(TypeError);
    expect(() => new D1Client({})).toThrow(TypeError);
    expect(() => new D1Client(db)).not.toThrow();
  });

  test('implements every method GenericDataService calls', () => {
    const client = new D1Client(db);
    for (const method of ['all', 'first', 'run', 'generateId', 'getCurrentTimestamp']) {
      expect(typeof client[method]).toBe('function');
    }
  });

  test('all returns rows, and an empty array rather than undefined', async () => {
    const client = new D1Client(db);
    expect(await client.all('SELECT 1')).toEqual([]);
    db.rows.push({ id: 'a' });
    expect(await client.all('SELECT 1')).toEqual([{ id: 'a' }]);
  });

  test('first returns null rather than undefined on no match', async () => {
    expect(await new D1Client(db).first('SELECT 1')).toBeNull();
  });

  test('binds parameters, and skips bind() when there are none', async () => {
    const client = new D1Client(db);
    await client.all('SELECT * FROM t WHERE a = ?', ['x']);
    await client.all('SELECT * FROM t');
    expect(db.calls[0].params).toEqual(['x']);
    // D1 rejects .bind() on a statement with no placeholders.
    expect(db.calls[1].params).toEqual([]);
  });

  test('run reports success and carries meta through', async () => {
    const result = await new D1Client(db).run('UPDATE t SET a = ?', [1]);
    expect(result).toEqual({ success: true, meta: { changes: 1 } });
  });

  test('generateId returns distinct UUIDs', () => {
    const client = new D1Client(db);
    const ids = new Set(Array.from({ length: 50 }, () => client.generateId()));
    expect(ids.size).toBe(50);
    expect([...ids][0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  test('getCurrentTimestamp returns a parseable ISO-8601 string', () => {
    const t = new D1Client(db).getCurrentTimestamp();
    expect(Number.isNaN(Date.parse(t))).toBe(false);
    expect(t).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  test('batch rejects a non-array', async () => {
    await expect(new D1Client(db).batch('nope')).rejects.toThrow(TypeError);
  });
});

describe('GenericDataService over D1Client', () => {
  test('drives a real query through the adapter', async () => {
    // The end-to-end path that threw before D1Client existed.
    const manager = new SchemaManager();
    manager.registerModel('widgets', {
      tableName: 'widgets',
      columns: {
        id: { type: 'text', primaryKey: true },
        name: { type: 'text' },
        qty: { type: 'integer' }
      }
    });

    const db = mockD1();
    // GenericDataService resolves its schema from the shared singleton, so the
    // model has to be registered there; register and remove it in this test
    // rather than leaving it for later files.
    schemaManager.registerModel('widgets', manager.getModel('widgets'));
    try {
      const widgets = new GenericDataService(new D1Client(db), 'widgets');
      await widgets.findAll({ where: { qty: { $gte: 5 } }, orderBy: { name: 'asc' }, limit: 10 });

      const select = db.calls.find((c) => c.sql.startsWith('SELECT *'));
      expect(select.sql).toBe(
        'SELECT * FROM widgets WHERE qty >= ? ORDER BY name ASC LIMIT ? OFFSET ?'
      );
      expect(select.params).toEqual([5, 10, 0]);
    } finally {
      schemaManager.clearSchemaCache('widgets');
      schemaManager.getAllModels().delete('widgets');
    }
  });

  test('refuses an option key it does not understand, rather than dropping it', async () => {
    // findAll({ filters: ... }) used to run with no WHERE clause and return the
    // whole table -- the plausible guess, since find(), count() and paginate()
    // take their criteria positionally while findAll takes { where }. Silently
    // returning every row is the data-exposure version of this class's
    // undeclared-column hazard, so it is refused the same way.
    schemaManager.registerModel('sprockets', {
      tableName: 'sprockets',
      columns: { id: { type: 'text', primaryKey: true }, owner: { type: 'text' } }
    });
    const db = mockD1();
    try {
      const sprockets = new GenericDataService(new D1Client(db), 'sprockets');
      await expect(
        sprockets.findAll({ filters: { owner: 'tenant-a' } })
      ).rejects.toThrow(/unknown option\(s\) 'filters'.*Filter criteria go in `where`/s);
      expect(db.calls).toHaveLength(0);

      await expect(sprockets.findAll({ limit: 5, typo: 1 })).rejects.toThrow(/'typo'/);
      // The documented keys still pass.
      await sprockets.findAll({ where: { owner: 'tenant-a' }, limit: 5, offset: 0 });
      expect(db.calls[0].sql).toBe('SELECT * FROM sprockets WHERE owner = ? LIMIT ? OFFSET ?');
    } finally {
      schemaManager.clearSchemaCache('sprockets');
      schemaManager.getAllModels().delete('sprockets');
    }
  });

  test('still refuses an undeclared column through the adapter', async () => {
    schemaManager.registerModel('gadgets', {
      tableName: 'gadgets',
      columns: { id: { type: 'text', primaryKey: true } }
    });
    try {
      const gadgets = new GenericDataService(new D1Client(mockD1()), 'gadgets');
      await expect(
        gadgets.findAll({ where: { 'id = 1 OR 1=1 --': 'x' } })
      ).rejects.toThrow(/Unknown column/);
    } finally {
      schemaManager.clearSchemaCache('gadgets');
      schemaManager.getAllModels().delete('gadgets');
    }
  });
});
