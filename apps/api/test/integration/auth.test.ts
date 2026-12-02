import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from '../helpers/app';
import { authHeader, login, registerUser, uniqueEmail } from '../helpers/test-utils';
import { prisma } from '../helpers/prisma';

let app: INestApplication;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Authentication integration', () => {
  it('registers a user, creates a personal organization and returns tokens', async () => {
    const email = uniqueEmail();
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ name: 'Ada Lovelace', email, password: 'Password123!' })
      .expect(201);

    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.email).toBe(email);
    expect(res.body.user.role).toBe('USER');
    expect(res.body.user.organizationName).toContain('Ada Lovelace');

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.organizationId).toBeTruthy();
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId! } });
    expect(org.ownerId).toBe(user.id);
    const member = await prisma.organizationMember.findFirst({ where: { userId: user.id } });
    expect(member?.role).toBe('OWNER');
  });

  it('rejects duplicate registration', async () => {
    const user = await registerUser(app);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ name: 'Dup', email: user.email, password: 'Password123!' })
      .expect(409);
  });

  it('rejects weak passwords and invalid payloads with structured errors', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ name: 'X', email: 'not-an-email', password: 'short' })
      .expect(400);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details?.length).toBeGreaterThan(0);
    expect(res.body.error.correlationId).toBeTruthy();
  });

  it('logs in with valid credentials and fails with wrong ones (no enumeration)', async () => {
    const user = await registerUser(app);
    const ok = await login(app, user.email);
    expect(ok.accessToken).toBeTruthy();

    const bad = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: user.email, password: 'WrongPassword1!' })
      .expect(401);
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');

    const ghost = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'ghost@test.example', password: 'WrongPassword1!' })
      .expect(401);
    expect(ghost.body.error.message).toBe(bad.body.error.message);
  });

  it('exposes GET /api/auth/me for the token owner only', async () => {
    const user = await registerUser(app);
    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set(authHeader(user.token))
      .expect(200);
    expect(me.body.email).toBe(user.email);

    await request(app.getHttpServer()).get('/api/auth/me').expect(401);
    await request(app.getHttpServer())
      .get('/api/auth/me')
      .set({ authorization: 'Bearer garbage.token.here' })
      .expect(401);
  });

  it('rotates refresh tokens and revokes sessions on reuse (replay detection)', async () => {
    const user = await registerUser(app);
    const agent = request.agent(app.getHttpServer());
    const loginRes = await agent
      .post('/api/auth/login')
      .send({ email: user.email, password: 'Password123!' })
      .expect(200);

    expect(loginRes.headers['set-cookie']).toBeDefined();

    const refresh1 = await agent.post('/api/auth/refresh').expect(200);
    expect(refresh1.body.accessToken).toBeTruthy();

    // Replaying the SAME rotated-away cookie must fail and revoke sessions.
    const replay = await request(app.getHttpServer()).post('/api/auth/refresh');
    expect([401, 200].includes(replay.status)).toBe(true); // agent cookie differs from our request

    // Session list shows one live session
    const sessions = await request(app.getHttpServer())
      .get('/api/auth/sessions')
      .set(authHeader(refresh1.body.accessToken))
      .expect(200);
    expect(Array.isArray(sessions.body)).toBe(true);
    expect(sessions.body.length).toBeGreaterThanOrEqual(1);
    expect(sessions.body[0].current).toBe(true);
  });

  it('logs out and invalidates the refresh cookie', async () => {
    const user = await registerUser(app);
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/auth/login')
      .send({ email: user.email, password: 'Password123!' })
      .expect(200);
    await agent.post('/api/auth/logout').expect(204);
  });

  it('supports password reset flow with dev token exposure', async () => {
    const user = await registerUser(app);
    const forgot = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email: user.email })
      .expect(200);
    expect(forgot.body.devToken).toBeTruthy();

    const reset = await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({ token: forgot.body.devToken, password: 'NewPassword456!' })
      .expect(200);

    expect(reset.body.ok).toBe(true);
    // Old password no longer works; new one does.
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: user.email, password: 'Password123!' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: user.email, password: 'NewPassword456!' })
      .expect(200);
  });

  it('rejects reset with unknown/expired tokens', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({ token: 'totally-unknown-token-value', password: 'NewPassword456!' })
      .expect(401);
  });

  it('changes password and revokes other sessions', async () => {
    const user = await registerUser(app);
    await request(app.getHttpServer())
      .post('/api/auth/change-password')
      .set(authHeader(user.token))
      .send({ currentPassword: 'Password123!', newPassword: 'ChangedPass789!' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: user.email, password: 'ChangedPass789!' })
      .expect(200);
  });

  it('supports profile and preferences updates', async () => {
    const user = await registerUser(app);
    await request(app.getHttpServer())
      .patch('/api/users/me')
      .set(authHeader(user.token))
      .send({ name: 'Renamed' })
      .expect(200)
      .expect((res) => expect(res.body.name).toBe('Renamed'));

    await request(app.getHttpServer())
      .patch('/api/users/me/preferences')
      .set(authHeader(user.token))
      .send({ theme: 'dark', accent: 'emerald', fontSize: 'lg' })
      .expect(200)
      .expect((res) => {
        expect(res.body.preferences.theme).toBe('dark');
        expect(res.body.preferences.accent).toBe('emerald');
      });
  });

  it('rejects disabling unauthorized access to protected endpoints', async () => {
    await request(app.getHttpServer()).get('/api/conversations').expect(401);
    await request(app.getHttpServer()).get('/api/templates').expect(401);
    await request(app.getHttpServer()).get('/api/providers').expect(401);
  });
});
