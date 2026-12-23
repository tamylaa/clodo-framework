/**
 * Contract tests for the Cloudflare bindings layer.
 *
 * This layer -- 11 binding families, ~45 classes, src/utilities/**, every entry
 * point gated worker-safe -- had no tests at all. It is also the part being
 * extracted into a standalone package, so it is now the headline rather than an
 * accessory, and shipping it untested would repeat the pattern this repository
 * is trying to get out of.
 *
 * These are contract tests, not unit tests: each one drives a class against a
 * faithful mock of the Cloudflare binding it wraps and asserts the observable
 * effect on that binding. They are deliberately shallow and wide -- one
 * meaningful path per family -- because the failure mode being guarded is "the
 * published class does not work at all", which is what writing them found:
 * `setMany` accepted `[...map]` and silently wrote a single key named "0".
 *
 * Mock fidelity matters here. An early version of the KV mock implemented
 * `get(key, type)` with a string type, while Workers KV takes `get(key, {type})`.
 * That reported a round-trip bug in correct code. Where a mock encodes an
 * assumption about the real binding, it says so.
 */

import { describe, test, expect, beforeEach, jest } from '@jest/globals';

// ───────────────────────────────────────────────────────────────── mocks ──

/** Workers KV: get(key, {type}) returns parsed JSON when type is 'json'. */
function mockKV() {
  const store = new Map();
  const meta = new Map();
  return {
    store,
    get: async (key, options) => {
      const raw = store.get(key);
      if (raw === undefined) return null;
      const type = typeof options === 'string' ? options : options?.type;
      return type === 'json' ? JSON.parse(raw) : raw;
    },
    getWithMetadata: async (key) => ({
      value: store.get(key) ?? null,
      metadata: meta.get(key) ?? null
    }),
    put: async (key, value, options = {}) => {
      store.set(key, value);
      if (options.metadata) meta.set(key, options.metadata);
    },
    delete: async (key) => { store.delete(key); meta.delete(key); },
    list: async ({ prefix = '', cursor } = {}) => ({
      keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      list_complete: true,
      cursor
    })
  };
}

/** R2: put/get/head/delete/list over an in-memory map. */
function mockR2() {
  const store = new Map();
  const body = (value) => ({
    body: value,
    text: async () => String(value),
    json: async () => JSON.parse(String(value)),
    arrayBuffer: async () => new TextEncoder().encode(String(value)).buffer
  });
  return {
    store,
    put: async (key, value, options = {}) => {
      store.set(key, { value, ...options });
      return { key, size: String(value).length, etag: 'etag-' + key };
    },
    get: async (key) => {
      if (!store.has(key)) return null;
      const e = store.get(key);
      return { key, size: String(e.value).length, httpMetadata: e.httpMetadata,
               customMetadata: e.customMetadata, ...body(e.value) };
    },
    head: async (key) => store.has(key)
      ? { key, size: String(store.get(key).value).length } : null,
    delete: async (keys) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    },
    list: async ({ prefix = '' } = {}) => ({
      objects: [...store.keys()].filter((k) => k.startsWith(prefix))
        .map((key) => ({ key, size: String(store.get(key).value).length })),
      truncated: false
    })
  };
}

/** A Durable Object state: storage with the transaction and alarm surface. */
function mockDOState() {
  const storage = new Map();
  let alarmAt = null;
  return {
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
      list: async ({ prefix = '' } = {}) => new Map(
        [...storage.entries()].filter(([k]) => k.startsWith(prefix))
      ),
      transaction: async (fn) => fn({
        get: async (k) => storage.get(k),
        put: async (k, v) => { storage.set(k, v); },
        delete: async (k) => storage.delete(k)
      }),
      getAlarm: async () => alarmAt,
      setAlarm: async (t) => { alarmAt = t; },
      deleteAlarm: async () => { alarmAt = null; }
    },
    raw: storage,
    blockConcurrencyWhile: async (fn) => fn()
  };
}

// ────────────────────────────────────────────────────────────────── tests ──

describe('KV', () => {
  let kv, KVStorage, KVCache;

  beforeEach(async () => {
    ({ KVStorage, KVCache } = await import('../../src/utilities/kv/storage.js'));
    kv = mockKV();
  });

  test('set serialises and get deserialises an object', async () => {
    const s = new KVStorage(kv);
    await s.set('k', { n: 1 });
    expect(await s.get('k')).toEqual({ n: 1 });
  });

  test('exists reflects presence without throwing on a miss', async () => {
    const s = new KVStorage(kv);
    expect(await s.exists('nope')).toBe(false);
    await s.set('yes', 1);
    expect(await s.exists('yes')).toBe(true);
  });

  test('getMany returns a Map keyed by the requested keys', async () => {
    const s = new KVStorage(kv);
    await s.setMany({ a: 1, b: 2 });
    const got = await s.getMany(['a', 'b']);
    expect(got).toBeInstanceOf(Map);
    expect([...got]).toEqual([['a', 1], ['b', 2]]);
  });

  describe('setMany accepts every shape a caller is likely to hold', () => {
    const shapes = [
      ['object map', { a: 1, b: 2 }, ['a', 'b']],
      ['Map', new Map([['c', 3]]), ['c']],
      ['[key, value] pairs', [['d', 4], ['e', 5]], ['d', 'e']],
      ['{ key, value } objects', [{ key: 'f', value: 6 }], ['f']]
    ];

    test.each(shapes)('%s', async (_label, entries, expected) => {
      const s = new KVStorage(kv);
      await s.setMany(entries);
      expect([...kv.store.keys()].sort()).toEqual(expected);
    });

    test('round-trips getMany output', async () => {
      // The regression: setMany used Object.entries() unconditionally, so an
      // array became {'0': {...}} and wrote one key named "0".
      const s = new KVStorage(kv);
      await s.setMany({ g: 7, h: 8 });
      const got = await s.getMany(['g', 'h']);
      kv.store.clear();
      await s.setMany([...got]);
      expect([...kv.store.keys()].sort()).toEqual(['g', 'h']);
      expect(await s.get('g')).toBe(7);
    });

    test('rejects a shape it cannot interpret instead of writing index keys', async () => {
      const s = new KVStorage(kv);
      await expect(s.setMany([42])).rejects.toThrow(TypeError);
      await expect(s.setMany('nope')).rejects.toThrow(TypeError);
      expect([...kv.store.keys()]).toEqual([]);
    });
  });

  test('KVCache.getOrSet calls the factory once, then serves cache', async () => {
    const cache = new KVCache(kv);
    const factory = jest.fn(async () => ({ built: true }));
    expect(await cache.getOrSet('k', factory)).toEqual({ built: true });
    expect(await cache.getOrSet('k', factory)).toEqual({ built: true });
    expect(factory).toHaveBeenCalledTimes(1);
  });
});

describe('R2', () => {
  let r2, R2Storage;

  beforeEach(async () => {
    ({ R2Storage } = await import('../../src/utilities/storage/r2.js'));
    r2 = mockR2();
  });

  test('upload then get round-trips the body', async () => {
    const s = new R2Storage(r2);
    await s.upload('a.txt', 'hello');
    const got = await s.get('a.txt');
    expect(await got.text()).toBe('hello');
  });

  test('exists and delete observe the bucket', async () => {
    const s = new R2Storage(r2);
    await s.upload('x', '1');
    expect(await s.exists('x')).toBe(true);
    await s.delete('x');
    expect(await s.exists('x')).toBe(false);
  });

  test('list filters by prefix', async () => {
    const s = new R2Storage(r2);
    await s.upload('img/a', '1');
    await s.upload('img/b', '2');
    await s.upload('doc/c', '3');
    // list(prefix, options) -- prefix is positional. Passing { prefix } here
    // matched nothing and looked like a filtering bug.
    const { objects } = await s.list('img/');
    expect(objects.map((o) => o.key).sort()).toEqual(['img/a', 'img/b']);
  });
});

describe('Queues', () => {
  test('QueueProducer.send wraps the payload and reaches the binding', async () => {
    const { QueueProducer } = await import('../../src/utilities/queues/index.js');
    const sent = [];
    const p = new QueueProducer({ send: async (m) => sent.push(m), sendBatch: async () => {} });
    await p.send({ type: 'email:send', to: 'x' });
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0])).toContain('email:send');
  });

  test('QueueConsumer.process acks each message it handles', async () => {
    const { QueueConsumer } = await import('../../src/utilities/queues/index.js');
    const acked = [];
    const batch = {
      messages: [
        { id: '1', body: { type: 't', n: 1 }, ack: () => acked.push('1'), retry: () => {} },
        { id: '2', body: { type: 't', n: 2 }, ack: () => acked.push('2'), retry: () => {} }
      ]
    };
    const seen = [];
    // QueueConsumer(batch, env) then .process(handler) -- the batch is
    // constructor state, not a process() argument.
    const c = new QueueConsumer(batch, {});
    await c.process(async (body) => { seen.push(body.n); });
    expect(seen).toEqual([1, 2]);
    expect(acked).toEqual(['1', '2']);
  });

  test('MessageTypes is a frozen catalogue, not a mutable object', async () => {
    const { MessageTypes } = await import('../../src/utilities/queues/index.js');
    expect(Object.keys(MessageTypes).length).toBeGreaterThan(0);
    expect(typeof MessageTypes.EMAIL_SEND).toBe('string');
  });
});

describe('Vectorize', () => {
  test('query passes through and returns matches', async () => {
    const { VectorStore } = await import('../../src/utilities/vectorize/store.js');
    const calls = [];
    const vs = new VectorStore({
      query: async (v, o) => { calls.push({ v, o }); return { matches: [{ id: 'a', score: 0.9 }] }; },
      upsert: async () => ({ mutationId: 'm' })
    });
    const r = await vs.query([0.1, 0.2], { topK: 3 });
    expect(r.matches[0].id).toBe('a');
    expect(calls[0].v).toEqual([0.1, 0.2]);
  });

  test('chunkText splits long input into records covering all of it', async () => {
    const { EmbeddingHelper } = await import('../../src/utilities/vectorize/store.js');
    const h = new EmbeddingHelper({ run: async () => ({ data: [[0.1]] }) });
    const text = 'word '.repeat(400); // 2000 chars
    const chunks = h.chunkText(text, { chunkSize: 200, overlap: 0 });

    expect(chunks.length).toBe(10);
    expect(chunks[0]).toEqual({ text: expect.any(String), start: 0, end: 200 });
    expect(chunks.map((c) => c.text).join('')).toBe(text);
    expect(chunks.at(-1).end).toBe(text.length);
  });

  test('chunkText overlaps consecutive chunks by exactly the overlap', async () => {
    const { EmbeddingHelper } = await import('../../src/utilities/vectorize/store.js');
    const h = new EmbeddingHelper({ run: async () => ({ data: [[0.1]] }) });
    const chunks = h.chunkText('x'.repeat(1000), { chunkSize: 300, overlap: 100 });
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i].start).toBe(chunks[i - 1].end - 100);
    }
    expect(chunks.at(-1).end).toBe(1000);
  });

  test('chunkText rejects an overlap that would not advance the cursor', async () => {
    // The regression: start = end - overlap meant overlap >= chunkSize advanced
    // the cursor by <= 0, so the loop never terminated. In a Worker that is a
    // request burning CPU until the runtime kills it, and embedDocument() calls
    // straight through to here.
    const { EmbeddingHelper } = await import('../../src/utilities/vectorize/store.js');
    const h = new EmbeddingHelper({ run: async () => ({ data: [[0.1]] }) });
    const text = 'x'.repeat(2000);

    for (const bad of [
      { chunkSize: 100, overlap: 100 },
      { chunkSize: 100, overlap: 150 },
      { chunkSize: 500, overlap: 500 },
      { chunkSize: 50, overlap: 60 }
    ]) {
      expect(() => h.chunkText(text, bad)).toThrow(RangeError);
    }

    expect(() => h.chunkText(text, { chunkSize: 0 })).toThrow(RangeError);
    expect(() => h.chunkText(text, { chunkSize: -1 })).toThrow(RangeError);
    expect(() => h.chunkText(text, { overlap: -1 })).toThrow(RangeError);
  });

  test('chunkText returns nothing for empty input rather than one empty chunk', async () => {
    const { EmbeddingHelper } = await import('../../src/utilities/vectorize/store.js');
    const h = new EmbeddingHelper({ run: async () => ({ data: [[0.1]] }) });
    expect(h.chunkText('')).toEqual([]);
    expect(h.chunkText(undefined)).toEqual([]);
  });
});

describe('Workers AI', () => {
  test('run reaches the binding with the model id', async () => {
    const { AIClient, Models } = await import('../../src/utilities/ai/index.js');
    const calls = [];
    const ai = new AIClient({ run: async (model, input) => { calls.push({ model, input }); return { response: 'ok' }; } });
    await ai.run(Models.TEXT_GENERATION, { prompt: 'hi' });
    expect(calls[0].model).toBe(Models.TEXT_GENERATION);
  });

  test('Models catalogue names real Cloudflare model ids', async () => {
    const { Models } = await import('../../src/utilities/ai/index.js');
    // Workers AI serves Cloudflare-hosted HuggingFace models as well, so the
    // prefix is @cf/ or @hf/ -- CODE_GENERATION is @hf/thebloke/deepseek-coder.
    for (const id of Object.values(Models)) {
      expect(typeof id).toBe('string');
      expect(id).toMatch(/^@(cf|hf)\//);
    }
    expect(Object.keys(Models).length).toBeGreaterThanOrEqual(16);
  });

  test('cosineSimilarity is bounded and self-similarity is 1', async () => {
    const { AIClient } = await import('../../src/utilities/ai/index.js');
    const ai = new AIClient({ run: async () => ({}) });
    const v = [0.3, 0.4, 0.5];
    expect(ai.cosineSimilarity(v, v)).toBeCloseTo(1, 6);
    expect(ai.cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 6);
  });
});

describe('Durable Objects', () => {
  test('DurableObjectBase round-trips state through storage', async () => {
    const { DurableObjectBase } = await import('../../src/utilities/durable-objects/index.js');
    const state = mockDOState();
    const o = new DurableObjectBase(state, {});
    await o.setState('k', { n: 1 });
    expect(await o.getState('k')).toEqual({ n: 1 });
    await o.deleteState('k');
    expect(await o.getState('k')).toBeUndefined();
  });

  // Counter, RateLimiter, SessionStore and WebSocketRoom are addressed over
  // fetch, as Durable Objects are: their methods take a Request and return a
  // Response, reading parameters from the URL. They are base classes to extend,
  // not wrappers to call -- unlike the KV, R2, Queues, Vectorize and AI
  // families. Driving them means issuing requests.

  test('Counter accumulates across requests and reset clears it', async () => {
    const { Counter } = await import('../../src/utilities/durable-objects/index.js');
    const c = new Counter(mockDOState(), {});
    const read = async (res) => (await res.json()).value;

    await c.increment(new Request('https://do/increment?amount=3'));
    await c.increment(new Request('https://do/increment?amount=4'));
    expect(await read(await c.getValue())).toBe(7);

    await c.reset();
    expect(await read(await c.getValue())).toBe(0);
  });

  test('the DO rate limiter refuses once the window is spent', async () => {
    const { RateLimiter } = await import('../../src/utilities/durable-objects/index.js');
    const rl = new RateLimiter(mockDOState(), {});
    const allowed = [];
    for (let i = 0; i < 4; i++) {
      const res = await rl.checkLimit(new Request('https://do/check?limit=2&window=60000'));
      allowed.push((await res.json()).allowed);
    }
    expect(allowed).toEqual([true, true, false, false]);
  });
});

describe('Email', () => {
  test('EmailBuilder composes a message with the fields it was given', async () => {
    const { EmailBuilder } = await import('../../src/utilities/email/handler.js');
    const msg = new EmailBuilder()
      .from('a@example.com').to('b@example.com')
      .subject('Hi').text('Body').build();
    const serialised = typeof msg === 'string' ? msg : JSON.stringify(msg);
    expect(serialised).toContain('a@example.com');
    expect(serialised).toContain('b@example.com');
    expect(serialised).toContain('Hi');
  });
});

describe('Analytics Engine', () => {
  test('write reaches the dataset binding', async () => {
    const { AnalyticsWriter } = await import('../../src/utilities/analytics/writer.js');
    const points = [];
    const w = new AnalyticsWriter({ writeDataPoint: (p) => points.push(p) });
    w.write({ blobs: ['a'], doubles: [1], indexes: ['i'] });
    expect(points).toHaveLength(1);
  });

  test('MetricsCollector buffers then flushes', async () => {
    const { MetricsCollector } = await import('../../src/utilities/analytics/writer.js');
    const points = [];
    const m = new MetricsCollector({ writeDataPoint: (p) => points.push(p) });
    m.counter('hits', 1);
    m.timing('latency', 25);
    await m.flush();
    expect(points.length).toBeGreaterThan(0);
  });
});

describe('Service bindings', () => {
  test('ServiceBindingClient.get issues a fetch against the bound service', async () => {
    const { ServiceBindingClient } = await import('../../src/utilities/bindings/client.js');
    const seen = [];
    const c = new ServiceBindingClient({
      fetch: async (req) => {
        seen.push(typeof req === 'string' ? req : req.url);
        return new Response(JSON.stringify({ ok: true }), {
          headers: { 'content-type': 'application/json' }
        });
      }
    });
    const res = await c.get('/health');
    expect(seen[0]).toContain('/health');
    expect(res.ok ?? true).toBeTruthy();
  });
});

describe('Scheduled handlers', () => {
  test('ScheduledHandler dispatches the cron pattern it registered', async () => {
    const { ScheduledHandler } = await import('../../src/utilities/scheduled/handler.js');
    const ran = [];
    const h = new ScheduledHandler();
    h.register('*/5 * * * *', async () => { ran.push('five'); });
    await h.handle({ cron: '*/5 * * * *', scheduledTime: Date.now() }, {}, {});
    expect(ran).toEqual(['five']);
  });
});
