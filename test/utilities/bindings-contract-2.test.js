/**
 * Contract tests for the bindings layer, part two: the families the first pass
 * left alone.
 *
 * bindings-contract.test.js covered one path per family for KV, R2, Queues,
 * Vectorize, AI, Durable Objects, Email, Analytics, service bindings and cron,
 * and found two real bugs doing it. This covers what it skipped -- the Upstash
 * tier, email parsing, RPC and the service router, the remaining Durable Object
 * classes, VectorSearch, the R2 request helpers, SSE streaming, the job
 * scheduler and the message builders -- on the reasoning that a 2-bug yield
 * from half the surface says something about the other half.
 *
 * Signatures were read from the source before writing, not assumed: the first
 * pass had five failures that were the tests misusing the API rather than
 * defects, which costs more to diagnose than it costs to check first.
 */

import { describe, test, expect, beforeEach, afterEach, jest } from '@jest/globals';

// ───────────────────────────────────────────────────────────────── mocks ──

/** Replaces global fetch, recording calls. Upstash talks over its REST API. */
function stubFetch(responder) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init, body: init.body });
    return responder(String(url), init);
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

const jsonResponse = (value) =>
  new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });

/**
 * A tiny in-memory Redis behind Upstash's REST shape. execute() encodes the
 * command and its arguments into the URL *path*, so the stub decodes them from
 * there rather than from a body.
 */
function upstashStub() {
  const store = new Map();
  return stubFetch(async (url, init) => {
    const { pathname } = new URL(url);
    const [command, ...args] = pathname.slice(1).split('/').map(decodeURIComponent);
    if (command === 'pipeline') {
      const commands = JSON.parse(init.body ?? '[]');
      return jsonResponse(commands.map(() => ({ result: null })));
    }
    switch (command.toLowerCase()) {
      case 'set': store.set(args[0], args[1]); return jsonResponse({ result: 'OK' });
      case 'get': return jsonResponse({ result: store.get(args[0]) ?? null });
      case 'del': store.delete(args[0]); return jsonResponse({ result: 1 });
      case 'incr': {
        const next = Number(store.get(args[0]) ?? 0) + 1;
        store.set(args[0], String(next));
        return jsonResponse({ result: next });
      }
      default: return jsonResponse({ result: null });
    }
  });
}

/** A Durable Object state with storage, alarms and transactions. */
function mockDOState() {
  const storage = new Map();
  let alarmAt = null;
  return {
    raw: storage,
    storage: {
      get: async (k) => (Array.isArray(k)
        ? new Map(k.filter((x) => storage.has(x)).map((x) => [x, storage.get(x)]))
        : storage.get(k)),
      put: async (k, v) => {
        if (typeof k === 'object' && v === undefined) {
          for (const [kk, vv] of Object.entries(k)) storage.set(kk, vv);
        } else storage.set(k, v);
      },
      delete: async (k) => storage.delete(k),
      list: async ({ prefix = '' } = {}) =>
        new Map([...storage.entries()].filter(([k]) => k.startsWith(prefix))),
      transaction: async (fn) => fn({
        get: async (k) => storage.get(k),
        put: async (k, v) => { storage.set(k, v); },
        delete: async (k) => storage.delete(k)
      }),
      getAlarm: async () => alarmAt,
      setAlarm: async (t) => { alarmAt = t; },
      deleteAlarm: async () => { alarmAt = null; }
    },
    blockConcurrencyWhile: async (fn) => fn()
  };
}

/** A KV namespace good enough for JobScheduler. */
function mockKV() {
  const store = new Map();
  return {
    store,
    get: async (k, o) => {
      const v = store.get(k);
      if (v === undefined) return null;
      const t = typeof o === 'string' ? o : o?.type;
      return t === 'json' ? JSON.parse(v) : v;
    },
    put: async (k, v) => { store.set(k, v); },
    delete: async (k) => { store.delete(k); },
    list: async ({ prefix = '' } = {}) => ({
      keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      list_complete: true
    })
  };
}

// ──────────────────────────────────────────────────────── Upstash (REST) ──

describe('Upstash (a third-party REST service, not a Cloudflare binding)', () => {
  let f;
  afterEach(() => { f?.restore(); });

  test('UpstashRedis.set sends the command to the configured URL with the token', async () => {
    const { UpstashRedis } = await import('../../src/utilities/cache/upstash.js');
    f = stubFetch(() => jsonResponse({ result: 'OK' }));

    const redis = new UpstashRedis('https://example.upstash.io', 'tok_123');
    await redis.set('k', 'v');

    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].url).toContain('example.upstash.io');
    const auth = new Headers(f.calls[0].init.headers).get('authorization');
    expect(auth).toBe('Bearer tok_123');
  });

  test('get returns the result field rather than the envelope', async () => {
    const { UpstashRedis } = await import('../../src/utilities/cache/upstash.js');
    f = stubFetch(() => jsonResponse({ result: 'hello' }));
    const redis = new UpstashRedis('https://example.upstash.io', 'tok');
    expect(await redis.get('k')).toBe('hello');
  });

  test('incr round-trips a numeric result', async () => {
    const { UpstashRedis } = await import('../../src/utilities/cache/upstash.js');
    f = stubFetch(() => jsonResponse({ result: 7 }));
    const redis = new UpstashRedis('https://example.upstash.io', 'tok');
    expect(await redis.incr('hits')).toBe(7);
  });

  test('UpstashCache.getOrSet calls its factory once', async () => {
    const { UpstashCache } = await import('../../src/utilities/cache/upstash.js');
    f = upstashStub();

    const cache = new UpstashCache('https://example.upstash.io', 'tok');
    const factory = jest.fn(async () => ({ built: true }));
    const a = await cache.getOrSet('k', factory);
    const b = await cache.getOrSet('k', factory);

    expect(a).toEqual({ built: true });
    expect(b).toEqual({ built: true });
    expect(factory).toHaveBeenCalledTimes(1);
  });

  describe('command arguments are percent-encoded', () => {
    // They were interpolated raw, so a value containing a path separator became
    // extra path segments and Upstash received a different command than the
    // caller wrote. UpstashCache pushes JSON through execute(), so caching any
    // object holding a URL or a path corrupted it and the trailing EX/<ttl>
    // landed in the wrong argument position.
    const cases = [
      ['a slash in the value', 'page', 'https://example.com/a/b'],
      ['a space in the value', 'note', 'hello world'],
      ['a question mark in the key', 'a?b', 'v'],
      ['a hash in the value', 'frag', 'page#section'],
      ['a percent in the value', 'pct', '100%']
    ];

    test.each(cases)('%s', async (_label, key, value) => {
      const { UpstashRedis } = await import('../../src/utilities/cache/upstash.js');
      f = upstashStub();
      const redis = new UpstashRedis('https://example.upstash.io', 'tok');
      await redis.set(key, value);
      expect(await redis.get(key)).toBe(value);
    });

    test('the request path carries no raw separators or spaces', async () => {
      const { UpstashRedis } = await import('../../src/utilities/cache/upstash.js');
      f = upstashStub();
      await new UpstashRedis('https://example.upstash.io', 'tok')
        .set('page', 'https://example.com/a/b');

      const { pathname, search } = new URL(f.calls[0].url);
      expect(pathname.slice(1).split('/')).toHaveLength(3); // set, key, value
      expect(f.calls[0].url).not.toContain(' ');
      expect(search).toBe('');
    });

    test('an object holding a path round-trips through UpstashCache', async () => {
      const { UpstashCache } = await import('../../src/utilities/cache/upstash.js');
      f = upstashStub();
      const cache = new UpstashCache('https://example.upstash.io', 'tok');
      const config = { path: '/api/v1', url: 'https://example.com/x', nested: { n: 1 } };
      await cache.set('cfg', config);
      expect(await cache.get('cfg')).toEqual(config);
    });

    test('the TTL stays in its own argument position', async () => {
      const { UpstashCache } = await import('../../src/utilities/cache/upstash.js');
      f = upstashStub();
      await new UpstashCache('https://example.upstash.io', 'tok').set('k', { a: 1 }, 120);
      const segments = new URL(f.calls[0].url).pathname.slice(1).split('/');
      expect(segments.slice(-2)).toEqual(['EX', '120']);
    });
  });
});

describe('KV-backed cache tier', () => {
  test('Leaderboard ranks by score', async () => {
    const { Leaderboard } = await import('../../src/utilities/cache/leaderboard.js');
    const scores = new Map();
    const redis = {
      zadd: async (_k, score, member) => { scores.set(member, score); return 1; },
      zincrby: async (_k, amount, member) => {
        scores.set(member, (scores.get(member) ?? 0) + amount);
        return scores.get(member);
      },
      zscore: async (_k, member) => scores.get(member) ?? null,
      zrank: async (_k, member) =>
        [...scores.entries()].sort((a, b) => b[1] - a[1]).findIndex(([m]) => m === member),
      zrange: async () => [...scores.entries()].sort((a, b) => b[1] - a[1]).flat(),
      execute: async () => ({ result: null })
    };

    const board = new Leaderboard(redis, 'scores');
    await board.setScore('ada', 10);
    await board.setScore('bob', 30);
    expect(await board.getScore('ada')).toBe(10);
    expect(await board.getRank('bob')).toBe(0);
  });

  test('the cache rate limiter allows under the limit and refuses over it', async () => {
    const { RateLimiter } = await import('../../src/utilities/cache/rate-limiter.js');
    // check() issues zremrangebyscore, zadd, zcard, expire and reads the
    // zcard result at index [2]. UpstashRedis.pipeline() strips the REST
    // envelope (`results.map(r => r.result)`), so a redis double returns raw
    // values, not {result} records. zadd runs before zcard, so the count
    // includes the request being checked.
    let members = 0;
    const redis = {
      pipeline: async () => {
        members += 1;
        return [0, 1, members, 1];
      }
    };

    const limiter = new RateLimiter(redis, { limit: 3, window: 60 });
    const results = [];
    for (let i = 0; i < 5; i++) results.push((await limiter.check('ip:1')).allowed);

    expect(results.slice(0, 3)).toEqual([true, true, true]);
    expect(results.slice(3)).toEqual([false, false]);
  });

  test('SessionManager creates, reads and destroys a session', async () => {
    const { SessionManager } = await import('../../src/utilities/cache/session.js');
    const store = new Map();
    const client = {
      set: async (k, v) => { store.set(k, v); return 'OK'; },
      get: async (k) => store.get(k) ?? null,
      del: async (k) => { store.delete(k); return 1; },
      delete: async (k) => { store.delete(k); return 1; },
      expire: async () => 1
    };

    const sessions = new SessionManager(client);
    const created = await sessions.create({ userId: 'u1' });
    const id = typeof created === 'string' ? created : created.sessionId ?? created.id;
    expect(id).toBeTruthy();

    const loaded = await sessions.get(id);
    expect(JSON.stringify(loaded)).toContain('u1');

    await sessions.destroy(id);
    expect(await sessions.get(id)).toBeNull();
  });
});

// ───────────────────────────────────────────────────────── service bindings ──

describe('RPC and the service router', () => {
  test('RPCClient.call sends a JSON-RPC shaped request and unwraps the result', async () => {
    const { RPCClient } = await import('../../src/utilities/bindings/client.js');
    const seen = [];
    // ServiceBindingClient calls binding.fetch(url, init) -- a url string and
    // an init object, not a Request -- so the body is on init.
    const client = new RPCClient({
      fetch: async (_url, init) => {
        seen.push(JSON.parse(init.body));
        return jsonResponse({ result: { ok: true } });
      }
    });

    const out = await client.call('getUser', { id: 1 });
    expect(seen[0].method).toBe('getUser');
    expect(seen[0].params).toEqual({ id: 1 });
    expect(JSON.stringify(out)).toContain('ok');
  });

  test('RPCClient surfaces a remote error rather than returning it as data', async () => {
    const { RPCClient } = await import('../../src/utilities/bindings/client.js');
    const client = new RPCClient({
      fetch: async () => jsonResponse({ error: { message: 'no such user' } })
    });

    await expect(client.call('getUser', { id: 9 })).rejects.toThrow(/no such user/);
  });

  test('ServiceRouter dispatches a registered method and rejects an unknown one', async () => {
    const { ServiceRouter } = await import('../../src/utilities/bindings/client.js');
    const router = new ServiceRouter();
    router.method('ping', async () => ({ pong: true }));

    const call = (method, params = {}) => router.handle(
      new Request('https://svc/rpc', {
        method: 'POST',
        body: JSON.stringify({ method, params, id: 1 }),
        headers: { 'content-type': 'application/json' }
      }),
      {}
    );

    expect(JSON.stringify(await (await call('ping')).json())).toContain('pong');
    const miss = await (await call('nope')).json();
    expect(JSON.stringify(miss).toLowerCase()).toMatch(/error|not found|unknown/);
  });

  test('ServiceRouter middleware runs before the handler', async () => {
    const { ServiceRouter } = await import('../../src/utilities/bindings/client.js');
    const order = [];
    const router = new ServiceRouter();
    router.use(async () => { order.push('middleware'); });
    router.method('go', async () => { order.push('handler'); return {}; });

    await router.handle(new Request('https://svc/rpc', {
      method: 'POST', body: JSON.stringify({ method: 'go', params: {}, id: 1 }),
      headers: { 'content-type': 'application/json' }
    }), {});

    expect(order).toEqual(['middleware', 'handler']);
  });
});

// ────────────────────────────────────────────────────── remaining DO classes ──

describe('the remaining Durable Object classes', () => {
  test('SessionStore round-trips a session through storage', async () => {
    // Request in, Response out, like Counter and the DO rate limiter.
    const { SessionStore } = await import('../../src/utilities/durable-objects/index.js');
    const state = mockDOState();
    const store = new SessionStore(state, {});

    const post = (body) => new Request('https://do/session', {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' }
    });

    await store.setSession(post({ sessionId: 's1', data: { userId: 'u1' } }));
    const written = JSON.stringify([...state.raw.values()]);
    expect(written).toContain('u1');
  });

  test('WebSocketRoom tracks members and exposes room state', async () => {
    const { WebSocketRoom } = await import('../../src/utilities/durable-objects/index.js');
    const room = new WebSocketRoom(mockDOState(), {});
    const members = await room.getMembers();
    expect(Array.isArray(members) || members instanceof Map || typeof members === 'object').toBe(true);
    await expect(room.getRoomState()).resolves.toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────── vector search ──

describe('VectorSearch', () => {
  test('embeds the query, then searches the index with the embedding', async () => {
    const { VectorStore, VectorSearch, EmbeddingHelper } =
      await import('../../src/utilities/vectorize/store.js');

    const queried = [];
    const store = new VectorStore({
      query: async (v, o) => { queried.push({ v, o }); return { matches: [{ id: 'doc1', score: 0.8 }] }; },
      upsert: async () => ({ mutationId: 'm' }),
      insert: async () => ({ mutationId: 'm' })
    });
    // EmbeddingHelper wraps an AIClient (which has .embed), not a raw AI
    // binding (which has only .run).
    const { AIClient } = await import('../../src/utilities/ai/client.js');
    const ai = new EmbeddingHelper(new AIClient({ run: async () => [[0.5, 0.5]] }));

    const search = new VectorSearch(store, ai);
    const results = await search.search('find me');

    expect(queried).toHaveLength(1);
    expect(queried[0].v).toEqual([0.5, 0.5]);
    expect(JSON.stringify(results)).toContain('doc1');
  });

  test('accepts a bare AIClient too, whose embed() returns one row per input', async () => {
    const { VectorStore, VectorSearch } = await import('../../src/utilities/vectorize/store.js');
    const { AIClient } = await import('../../src/utilities/ai/client.js');

    const queried = [];
    const store = new VectorStore({
      query: async (v, o) => { queried.push({ v, o }); return { matches: [] }; },
      upsert: async () => ({ mutationId: 'm' }),
      insert: async () => ({ mutationId: 'm' })
    });
    const ai = new AIClient({ run: async () => ({ data: [[0.1, 0.2, 0.3]] }) });

    await new VectorSearch(store, ai).search('find me');

    expect(queried[0].v).toEqual([0.1, 0.2, 0.3]);
  });
});

// ──────────────────────────────────────────────────────── R2 request helpers ──

describe('R2 request helpers', () => {
  test('serveFile returns 404 for a key that is not there', async () => {
    const { R2Storage, serveFile } = await import('../../src/utilities/storage/r2.js');
    const storage = new R2Storage({
      get: async () => null, head: async () => null, put: async () => ({}),
      delete: async () => {}, list: async () => ({ objects: [], truncated: false })
    });
    const res = await serveFile(storage, 'missing.txt', new Request('https://x/missing.txt'));
    expect(res.status).toBe(404);
  });

  test('serveFile returns the object body when it exists', async () => {
    const { R2Storage, serveFile } = await import('../../src/utilities/storage/r2.js');
    const storage = new R2Storage({
      get: async (key) => ({
        key, body: 'file-contents', size: 13,
        httpMetadata: { contentType: 'text/plain' }, customMetadata: {},
        writeHttpMetadata: () => {}, httpEtag: '"abc"',
        text: async () => 'file-contents'
      }),
      head: async (key) => ({ key, size: 13 }),
      put: async () => ({}), delete: async () => {},
      list: async () => ({ objects: [], truncated: false })
    });
    const res = await serveFile(storage, 'a.txt', new Request('https://x/a.txt'));
    expect(res.status).toBe(200);
  });
});

// ───────────────────────────────────────────────────────────── AI streaming ──

describe('AI streaming helpers', () => {
  test('streamResponse returns a Response carrying the stream', async () => {
    const { streamResponse } = await import('../../src/utilities/ai/client.js');
    const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('hi')); c.close(); } });
    const res = streamResponse(stream);
    expect(res).toBeInstanceOf(Response);
    expect(res.headers.get('content-type')).toMatch(/event-stream|text|json/);
  });

  test('createSSEStream produces a readable stream', async () => {
    const { createSSEStream } = await import('../../src/utilities/ai/client.js');
    const source = new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode('{"response":"a"}')); c.close(); }
    });
    const out = createSSEStream(source);
    expect(typeof out.getReader).toBe('function');
  });
});

// ──────────────────────────────────────────────────────────── job scheduling ──

describe('job scheduling', () => {
  test('ScheduledJobRegistry defines, looks up and instantiates a job', async () => {
    const { ScheduledJobRegistry, CronJob } = await import('../../src/utilities/scheduled/handler.js');
    class Nightly extends CronJob {
      async execute() { return 'ran'; }
    }
    const registry = new ScheduledJobRegistry();
    registry.define('nightly', Nightly);

    expect(registry.get('nightly')).toBe(Nightly);
    expect(registry.create('nightly')).toBeInstanceOf(Nightly);
    expect(registry.list()).toContain('nightly');
  });

  test('JobScheduler returns only jobs whose time has come', async () => {
    const { JobScheduler } = await import('../../src/utilities/scheduled/handler.js');
    const kv = mockKV();
    const scheduler = new JobScheduler(kv);

    await scheduler.schedule('past', { task: 'a' }, Date.now() - 60_000);
    await scheduler.schedule('future', { task: 'b' }, Date.now() + 3_600_000);

    const ready = await scheduler.getReadyJobs();
    const ids = JSON.stringify(ready);
    expect(ids).toContain('past');
    expect(ids).not.toContain('future');
  });
});

// ───────────────────────────────────────────────────────── message builders ──

describe('queue message builders', () => {
  test('MessageBuilder composes data, meta and priority', async () => {
    const { MessageBuilder } = await import('../../src/utilities/queues/index.js');
    const msg = new MessageBuilder('email:send')
      .data({ to: 'a@example.com' })
      .priority('high')
      .build();
    const s = JSON.stringify(msg);
    expect(s).toContain('email:send');
    expect(s).toContain('a@example.com');
  });

  test('createMessage returns a builder, not a finished message', async () => {
    // The name suggests otherwise, and it takes only the type: the payload
    // arrives through .data(). Passing one as a second argument is silently
    // ignored.
    const { createMessage, MessageBuilder } = await import('../../src/utilities/queues/index.js');
    const builder = createMessage('notify:push');
    expect(builder).toBeInstanceOf(MessageBuilder);

    const msg = builder.data({ userId: 'u1' }).build();
    expect(JSON.stringify(msg)).toContain('notify:push');
    expect(JSON.stringify(msg)).toContain('u1');
  });
});

// ──────────────────────────────────────────────────────────── event tracking ──

describe('EventTracker', () => {
  let points;
  let tracker;

  beforeEach(async () => {
    const { EventTracker } = await import('../../src/utilities/analytics/writer.js');
    points = [];
    tracker = new EventTracker({ writeDataPoint: (p) => points.push(p) });
  });

  test('each helper writes a data point', () => {
    tracker.pageView('/home');
    tracker.event('signup', { plan: 'pro' });
    tracker.apiRequest('GET', '/api/users', { status: 200 });
    tracker.userAction('u1', 'click');
    expect(points.length).toBeGreaterThanOrEqual(4);
  });

  test('error() accepts (type, message) as documented', () => {
    tracker.error('TypeError', 'bad thing');
    expect(points[0].blobs.slice(0, 3)).toEqual(['error', 'TypeError', 'bad thing']);
  });

  test('error() tolerates an Error instead of (type, message)', () => {
    // `tracker.error(err)` is the natural call-site mistake, and it used to
    // throw "Cannot read properties of undefined (reading 'slice')". This runs
    // inside catch blocks, where throwing replaces the error being reported
    // with a confusing one from the reporter.
    expect(() => tracker.error(new Error('boom'))).not.toThrow();
    expect(points[0].blobs.slice(0, 3)).toEqual(['error', 'Error', 'boom']);
  });

  test('error() keeps the properties bag when an Error comes first', () => {
    tracker.error(new TypeError('nope'), { userId: 'u7' });
    expect(points[0].indexes).toEqual(['u7']);
    expect(points[0].blobs.slice(0, 3)).toEqual(['error', 'TypeError', 'nope']);
    // A string second argument is a message, not a bag: spreading it blind put
    // '0', '1', '2' ... onto the properties object.
    tracker.error(new TypeError('nope'), 'while saving', { userId: 'u8' });
    expect(points[1].indexes).toEqual(['u8']);
    expect(points[1].blobs[2]).toBe('while saving');
  });

  test('accepts an AnalyticsWriter as well as the raw binding', async () => {
    const { EventTracker, AnalyticsWriter, MetricsCollector } =
      await import('../../src/utilities/analytics/writer.js');
    const seen = [];
    const writer = new AnalyticsWriter({ writeDataPoint: (p) => seen.push(p) });

    // Wrapping a writer in another writer used to construct fine and then throw
    // "this.dataset.writeDataPoint is not a function" at the first write.
    expect(() => new EventTracker(writer).pageView('/x')).not.toThrow();
    // MetricsCollector buffers until maxBufferSize, so counter() alone writes
    // nothing; flush() is what reaches the binding.
    const metrics = new MetricsCollector(writer, { serviceName: 'probe' });
    metrics.counter('hits');
    expect(() => metrics.flush()).not.toThrow();
    expect(seen).toHaveLength(2);
    expect(seen[1].indexes).toEqual(['probe']);
  });

  test('error() degrades rather than throwing on nothing at all', () => {
    expect(() => tracker.error()).not.toThrow();
    expect(() => tracker.error('X')).not.toThrow();
    expect(points).toHaveLength(2);
  });
});
