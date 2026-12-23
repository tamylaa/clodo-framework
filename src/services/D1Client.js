/**
 * A D1 client for GenericDataService.
 *
 * GenericDataService talks to `d1Client.all/first/run/generateId/
 * getCurrentTimestamp`, and nothing in this package implemented that interface:
 * a raw D1 binding has `prepare()`, `batch()` and `exec()`, none of the five.
 * So `new GenericDataService(env.DB, 'users')` threw on the first query and
 * every consumer had to write this adapter themselves, against a contract that
 * was documented nowhere. This is that adapter.
 *
 *   import { D1Client } from '@tamyla/clodo-runtime/services';
 *
 *   const users = new GenericDataService(new D1Client(env.DB), 'users');
 *
 * Worker-safe: uses only `crypto.randomUUID`, which Workers provides globally.
 */

export class D1Client {
  /**
   * @param {D1Database} binding - the D1 binding from `env`
   */
  constructor(binding) {
    if (!binding || typeof binding.prepare !== 'function') {
      throw new TypeError(
        'D1Client: expected a D1 binding with prepare(), e.g. new D1Client(env.DB).'
      );
    }
    this.db = binding;
  }

  /**
   * Bind parameters without calling `.bind()` on an empty list, which D1
   * rejects for a statement that has no placeholders.
   *
   * @param {string} sql
   * @param {unknown[]} params
   * @returns {D1PreparedStatement}
   */
  _prepare(sql, params = []) {
    const statement = this.db.prepare(sql);
    return params.length > 0 ? statement.bind(...params) : statement;
  }

  /**
   * @param {string} sql
   * @param {unknown[]} [params]
   * @returns {Promise<Object[]>} the rows, never null
   */
  async all(sql, params = []) {
    const { results } = await this._prepare(sql, params).all();
    return results ?? [];
  }

  /**
   * @param {string} sql
   * @param {unknown[]} [params]
   * @returns {Promise<Object|null>} the first row, or null when there is none
   */
  async first(sql, params = []) {
    return (await this._prepare(sql, params).first()) ?? null;
  }

  /**
   * @param {string} sql
   * @param {unknown[]} [params]
   * @returns {Promise<{success: boolean, meta: Object}>}
   */
  async run(sql, params = []) {
    const result = await this._prepare(sql, params).run();
    // D1 reports success on `result.success`; older shapes omit it, so an
    // absent flag with no thrown error counts as success rather than failure.
    return { success: result.success !== false, meta: result.meta ?? {} };
  }

  /**
   * Run several statements in one D1 batch (implicit transaction).
   *
   * @param {Array<{sql: string, params?: unknown[]}>} statements
   * @returns {Promise<Object[]>}
   */
  async batch(statements) {
    if (!Array.isArray(statements)) {
      throw new TypeError('D1Client.batch: expected an array of { sql, params }.');
    }
    return this.db.batch(
      statements.map(({ sql, params = [] }) => this._prepare(sql, params))
    );
  }

  /**
   * @returns {string} a UUID for a new row's primary key
   */
  generateId() {
    return crypto.randomUUID();
  }

  /**
   * @returns {string} an ISO-8601 timestamp for created_at / updated_at
   */
  getCurrentTimestamp() {
    return new Date().toISOString();
  }
}

export default D1Client;
