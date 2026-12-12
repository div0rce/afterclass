import { describe, expect, it } from 'vitest';
import { DEFAULT_PLACEMENT_BATCH, placementBatchConfig } from './placement-batch.js';

describe('placement batch config', () => {
  it('defaults to off with a 2 ms window, 64 per batch, 512 queued and a 2 s queue timeout', () => {
    expect(placementBatchConfig({})).toEqual({ enabled: false, windowMs: 2, maxBatch: 64, maxQueue: 512, queueTimeoutMs: 2000 });
    expect(placementBatchConfig({ QUAD_PLACE_BATCH: '' })).toEqual(DEFAULT_PLACEMENT_BATCH);
  });

  it('reads every variable', () => {
    expect(
      placementBatchConfig({ QUAD_PLACE_BATCH: 'on', QUAD_PLACE_BATCH_WINDOW_MS: '0', QUAD_PLACE_BATCH_MAX: '8', QUAD_PLACE_QUEUE_MAX: '8', QUAD_PLACE_QUEUE_TIMEOUT_MS: '100' }),
    ).toEqual({ enabled: true, windowMs: 0, maxBatch: 8, maxQueue: 8, queueTimeoutMs: 100 });
    expect(placementBatchConfig({ QUAD_PLACE_BATCH: 'off' }).enabled).toBe(false);
  });

  it.each([
    ['QUAD_PLACE_BATCH_WINDOW_MS', '-1'], ['QUAD_PLACE_BATCH_WINDOW_MS', '51'],
    ['QUAD_PLACE_BATCH_MAX', '0'], ['QUAD_PLACE_BATCH_MAX', '257'],
    ['QUAD_PLACE_QUEUE_MAX', '10001'],
    ['QUAD_PLACE_QUEUE_TIMEOUT_MS', '99'], ['QUAD_PLACE_QUEUE_TIMEOUT_MS', '10001'],
    ['QUAD_PLACE_BATCH_MAX', '1.5'], ['QUAD_PLACE_BATCH_MAX', 'lots'],
  ])('fails boot on %s=%s, naming the variable', (name, value) => {
    expect(() => placementBatchConfig({ [name]: value })).toThrow(name);
  });

  it('accepts each bound at its edge', () => {
    expect(placementBatchConfig({ QUAD_PLACE_BATCH_WINDOW_MS: '50', QUAD_PLACE_BATCH_MAX: '256', QUAD_PLACE_QUEUE_MAX: '10000', QUAD_PLACE_QUEUE_TIMEOUT_MS: '10000' })).toMatchObject({ windowMs: 50, maxBatch: 256, maxQueue: 10_000, queueTimeoutMs: 10_000 });
    expect(placementBatchConfig({ QUAD_PLACE_BATCH_MAX: '1', QUAD_PLACE_QUEUE_MAX: '1' })).toMatchObject({ maxBatch: 1, maxQueue: 1 });
  });

  it('refuses a queue smaller than one batch', () => {
    expect(() => placementBatchConfig({ QUAD_PLACE_BATCH_MAX: '64', QUAD_PLACE_QUEUE_MAX: '63' })).toThrow('QUAD_PLACE_QUEUE_MAX');
  });

  it('accepts only on and off for the flag', () => {
    expect(() => placementBatchConfig({ QUAD_PLACE_BATCH: 'true' })).toThrow('QUAD_PLACE_BATCH');
    expect(() => placementBatchConfig({ QUAD_PLACE_BATCH: 'ON' })).toThrow('QUAD_PLACE_BATCH');
  });

  it('reads only the record it is given', () => {
    const saved = process.env['QUAD_PLACE_BATCH'];
    process.env['QUAD_PLACE_BATCH'] = 'on';
    try {
      expect(placementBatchConfig({}).enabled).toBe(false);
    } finally {
      if (saved === undefined) delete process.env['QUAD_PLACE_BATCH'];
      else process.env['QUAD_PLACE_BATCH'] = saved;
    }
  });
});
