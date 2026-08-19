import { describe, it, expect } from 'vitest';
import { TokenBucket } from './rate-limiter.js';

describe('TokenBucket', () => {
  it('allows immediate acquisition up to the burst size', async () => {
    const bucket = new TokenBucket(10, 3);
    const start = Date.now();
    await bucket.acquire();
    await bucket.acquire();
    await bucket.acquire();
    expect(Date.now() - start).toBeLessThan(50); // no waiting within burst
  });

  it('delays once the burst is exhausted', async () => {
    const bucket = new TokenBucket(20, 1); // 1 token burst, refills at 20/sec (50ms each)
    await bucket.acquire(); // consumes the only token immediately

    const start = Date.now();
    await bucket.acquire(); // must wait for a refill
    const elapsed = Date.now() - start;

    expect(elapsed).toBeGreaterThanOrEqual(30); // roughly one refill interval
  });
}, 10000);
