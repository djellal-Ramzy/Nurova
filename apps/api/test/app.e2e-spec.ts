import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, type TestContext } from './support/harness.js';

const STRICT_LIMIT = 2;

describe('Application (e2e)', () => {
  let ctx: TestContext;

  afterEach(async () => {
    await ctx.app.close();
  });

  it('GET /api returns application metadata without authentication', async () => {
    ctx = await createTestApp();
    await request(ctx.app.getHttpServer())
      .get('/api')
      .expect(HttpStatus.OK)
      .expect({ name: 'NUVORA API', version: '0.1.0' });
  });

  it('rate-limits the login endpoint per client', async () => {
    ctx = await createTestApp({ authRateLimitPerMinute: STRICT_LIMIT });
    const attempt = () =>
      request(ctx.app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'nobody@nuvora.test', password: 'Whatever-123!' });
    await attempt().expect(HttpStatus.UNAUTHORIZED);
    await attempt().expect(HttpStatus.UNAUTHORIZED);
    await attempt().expect(HttpStatus.TOO_MANY_REQUESTS);
  });
});
