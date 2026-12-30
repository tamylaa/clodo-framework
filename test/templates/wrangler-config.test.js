/**
 * Every template needs its wrangler.toml in git, or `wrangler dev` fails in the
 * generated service. The root .gitignore once hid six of the eight, so they were
 * missing from every npm release while each checkout that had them looked fine.
 */
import { describe, expect, test } from '@jest/globals';
import { execFileSync } from 'child_process';
import { existsSync, readFileSync, readdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const templates = readdirSync(join(root, 'templates'), { withFileTypes: true })
  .filter(entry => entry.isDirectory() && existsSync(join(root, 'templates', entry.name, 'package.json')))
  .map(entry => entry.name);

describe('template wrangler.toml', () => {
  test('there are templates to check', () => {
    expect(templates.length).toBeGreaterThanOrEqual(8);
  });

  test.each(templates)('%s has one that git does not ignore', name => {
    const file = `templates/${name}/wrangler.toml`;
    expect(existsSync(join(root, file))).toBe(true);
    // Exit code 1 means "not ignored"
    let ignored = true;
    try {
      execFileSync('git', ['check-ignore', '-q', '--no-index', file], { cwd: root });
    } catch (error) {
      if (error.status !== 1) throw error;
      ignored = false;
    }
    expect(ignored).toBe(false);
  });

  test.each(templates)('%s has no empty id, which wrangler refuses even for local use', name => {
    const active = readFileSync(join(root, 'templates', name, 'wrangler.toml'), 'utf8')
      .split(/\r?\n/).filter(line => !line.trim().startsWith('#'));
    expect(active.filter(line => /^\s*(id|database_id)\s*=\s*""/.test(line))).toEqual([]);
  });
});
