/**
 * Logger latency regression tests [F1]
 *
 * The logger wrote its start time to the *request* but read it back from the
 * *response*, so reported latency collapsed to ~0ms on every request. Nothing
 * decorates a Response with `_startTime`, so the fallback `|| Date.now()` fired
 * every time and the subtraction always produced 0.
 *
 * A second defect compounded it: `composeMiddleware` in src/middleware/factories.js
 * invoked `postprocess(response)` without the request, while MiddlewareComposer
 * passed `postprocess(response, request)`. Behaviour therefore depended on which
 * composer a service happened to use.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [F1]
 */

import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { createLogger, composeMiddleware } from '../../src/middleware/factories.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Capture the logger's info lines. */
function captureLogger() {
  const lines = [];
  const sink = {
    log: (...args) => lines.push(args.join(' ')),
    info: (...args) => lines.push(args.join(' ')),
    debug: () => {},
    warn: () => {},
    error: () => {}
  };
  return { lines, sink };
}

/** Parse the "(123ms)" suffix out of a response log line. */
function parseLatency(line) {
  const match = /\((\d+)ms\)/.exec(line);
  return match ? Number(match[1]) : null;
}

describe('createLogger latency reporting', () => {
  let lines;
  let sink;

  beforeEach(() => {
    ({ lines, sink } = captureLogger());
  });

  it('reports real elapsed time for a slow handler', async () => {
    const logger = createLogger({ logger: sink, includeLatency: true });
    const request = new Request('https://svc.example/api/things');

    logger.preprocess(request);
    await sleep(60);
    logger.postprocess(new Response('ok', { status: 200 }), request);

    const responseLine = lines.find((l) => l.includes('←'));
    expect(responseLine).toBeDefined();

    const latency = parseLatency(responseLine);
    expect(latency).not.toBeNull();
    // The specific defect: this was always 0. Assert real elapsed time.
    expect(latency).toBeGreaterThanOrEqual(50);
  });

  it('does not report a fabricated 0ms when the request is unavailable', () => {
    const logger = createLogger({ logger: sink, includeLatency: true });

    // Called without a request (a composer that drops the second argument).
    logger.postprocess(new Response('ok', { status: 200 }), undefined);

    const responseLine = lines.find((l) => l.includes('←'));
    expect(responseLine).toBeDefined();
    // Honest "unknown" beats a confident, wrong 0ms.
    expect(responseLine).toContain('unknown');
    expect(parseLatency(responseLine)).toBeNull();
  });

  it('still logs the response status', () => {
    const logger = createLogger({ logger: sink, includeLatency: true });
    const request = new Request('https://svc.example/api/things');

    logger.preprocess(request);
    logger.postprocess(new Response('nope', { status: 503 }), request);

    const responseLine = lines.find((l) => l.includes('←'));
    expect(responseLine).toContain('503');
  });
});

describe('composeMiddleware passes the request to postprocess', () => {
  it('gives postprocess access to per-request state set in preprocess', async () => {
    const seen = [];

    const probe = {
      preprocess(request) {
        request._probeValue = 'set-in-preprocess';
        return null;
      },
      postprocess(response, request) {
        seen.push(request?._probeValue ?? null);
        return response;
      }
    };

    const composed = composeMiddleware(probe);
    await composed.execute(
      new Request('https://svc.example/x'),
      async () => new Response('ok')
    );

    // Previously this composer called postprocess(response) only, so the value was null.
    expect(seen).toEqual(['set-in-preprocess']);
  });

  it('reports real latency end to end through composeMiddleware', async () => {
    const { lines, sink } = captureLogger();
    const logger = createLogger({ logger: sink, includeLatency: true });

    const composed = composeMiddleware(logger);
    await composed.execute(new Request('https://svc.example/slow'), async () => {
      await sleep(60);
      return new Response('ok');
    });

    const responseLine = lines.find((l) => l.includes('←'));
    expect(responseLine).toBeDefined();
    expect(parseLatency(responseLine)).toBeGreaterThanOrEqual(50);
  });
});
