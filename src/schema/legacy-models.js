/**
 * Application models that used to be pre-registered by SchemaManager.js.
 *
 * These five -- users, magic_links, tokens, files, logs -- describe one
 * specific service's domain, not anything general: `magic_links` carries
 * `token`, `expires_at` and `used`, and `users` carries `is_email_verified`.
 * They were registered at module scope, so merely importing SchemaManager
 * registered them into every consumer's registry, and a consumer who declared
 * their own `users` table silently collided with this one.
 *
 * They are kept here, behind an explicit call, so the service that depends on
 * them can restore the old behaviour in one line without the library shipping
 * somebody else's tables to everyone.
 *
 *   import { schemaManager } from './SchemaManager.js';
 *   import { registerLegacyModels } from './legacy-models.js';
 *   registerLegacyModels(schemaManager);
 *
 * New code should call `schemaManager.registerModel()` with its own schema.
 */

/**
 * Register the five legacy application models on a SchemaManager.
 *
 * @param {import('./SchemaManager.js').SchemaManager} manager
 * @returns {string[]} the model names registered
 */
export function registerLegacyModels(manager) {
  if (!manager || typeof manager.registerModel !== 'function') {
    throw new TypeError('registerLegacyModels: expected a SchemaManager instance.');
  }

    manager.registerModel('users', {
    tableName: 'users',
    columns: {
      id: { type: 'text', primaryKey: true },
      email: { type: 'text', unique: true, required: true },
      name: { type: 'text' },
      is_email_verified: { type: 'integer', default: 0 },
      created_at: { type: 'text', required: true },
      updated_at: { type: 'text', required: true }
    },
    indexes: ['email'],
    validation: {
      required: ['email']
    }
  });

    manager.registerModel('magic_links', {
    tableName: 'magic_links',
    columns: {
      id: { type: 'text', primaryKey: true },
      token: { type: 'text', unique: true, required: true },
      user_id: { type: 'text', required: true },
      email: { type: 'text', required: true },
      expires_at: { type: 'text', required: true },
      used: { type: 'integer', default: 0 },
      created_at: { type: 'text', required: true }
    },
    relationships: {
      user: {
        model: 'users',
        type: 'belongsTo',
        foreignKey: 'user_id'
      }
    },
    indexes: ['token', 'user_id', 'expires_at']
  });

    manager.registerModel('tokens', {
    tableName: 'tokens',
    columns: {
      id: { type: 'text', primaryKey: true },
      token: { type: 'text', unique: true, required: true },
      user_id: { type: 'text', required: true },
      type: { type: 'text', required: true },
      expires_at: { type: 'text' },
      created_at: { type: 'text', required: true }
    },
    relationships: {
      user: {
        model: 'users',
        type: 'belongsTo',
        foreignKey: 'user_id'
      }
    },
    indexes: ['token', 'user_id', 'type']
  });

    manager.registerModel('files', {
    tableName: 'files',
    columns: {
      id: { type: 'text', primaryKey: true },
      filename: { type: 'text', required: true },
      original_name: { type: 'text', required: true },
      mime_type: { type: 'text', required: true },
      size: { type: 'integer', required: true },
      user_id: { type: 'text', required: true },
      path: { type: 'text', required: true },
      status: { type: 'text', default: 'uploaded' },
      created_at: { type: 'text', required: true },
      updated_at: { type: 'text', required: true }
    },
    relationships: {
      user: {
        model: 'users',
        type: 'belongsTo',
        foreignKey: 'user_id'
      }
    },
    indexes: ['user_id', 'status']
  });

    manager.registerModel('logs', {
    tableName: 'logs',
    columns: {
      id: { type: 'text', primaryKey: true },
      level: { type: 'text', required: true },
      message: { type: 'text', required: true },
      user_id: { type: 'text' },
      timestamp: { type: 'text', required: true },
      metadata: { type: 'text' }
    },
    indexes: ['level', 'user_id', 'timestamp']
  });

  return ['users', 'magic_links', 'tokens', 'files', 'logs'];
}
