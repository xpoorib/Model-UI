import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from '../helpers/app';
import { authHeader, registerUser } from '../helpers/test-utils';
import { prisma } from '../helpers/prisma';

let app: INestApplication;
let user: import('../helpers/test-utils').TestUser;
let admin: import('../helpers/test-utils').TestUser;
let other: import('../helpers/test-utils').TestUser;

beforeAll(async () => {
  app = await createTestApp();
  user = await registerUser(app, 'Files User');
  other = await registerUser(app, 'Other Files User');
  // Promote one account to ADMIN directly (admin bootstrap path).
  admin = await registerUser(app, 'Admin');
  await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('File upload integration', () => {
  let fileId: string;

  it('uploads a text file and returns metadata (never the raw key)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/files/upload')
      .set(authHeader(user.token))
      .attach('file', Buffer.from('# Notes\nHello attachment'), { filename: 'notes.md', contentType: 'text/markdown' })
      .expect(201);
    expect(res.body.fileName).toBe('notes.md');
    expect(res.body.mimeType).toBe('text/markdown');
    expect(res.body.fileUrl).toContain('/api/files/');
    fileId = res.body.id;
    expect(res.body.storageKey).toBeUndefined();
  });

  it('downloads the file for its owner with the right content type', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/files/${fileId}`)
      .set(authHeader(user.token))
      .expect(200);
    expect(res.headers['content-type']).toContain('text/markdown');
    expect(res.text).toContain('Hello attachment');
  });

  it('denies downloads to other users', async () => {
    await request(app.getHttpServer())
      .get(`/api/files/${fileId}`)
      .set(authHeader(other.token))
      .expect(403);
  });

  it('rejects unsupported file types', async () => {
    await request(app.getHttpServer())
      .post('/api/files/upload')
      .set(authHeader(user.token))
      .attach('file', Buffer.from('MZbinary'), { filename: 'evil.exe', contentType: 'application/x-msdownload' })
      .expect(415);
  });

  it('rejects path traversal filenames', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/files/upload')
      .set(authHeader(user.token))
      .attach('file', Buffer.from('x'), { filename: '../../.env', contentType: 'text/plain' })
      .expect(201);
    expect(res.body.fileName).not.toContain('..');
    await request(app.getHttpServer())
      .delete(`/api/files/${res.body.id}`)
      .set(authHeader(user.token))
      .expect(200);
  });

  it('deletes an unattached file', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/files/upload')
      .set(authHeader(user.token))
      .attach('file', Buffer.from('temp'), { filename: 'temp.txt', contentType: 'text/plain' })
      .expect(201);
    await request(app.getHttpServer())
      .delete(`/api/files/${res.body.id}`)
      .set(authHeader(user.token))
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/files/${res.body.id}`)
      .set(authHeader(user.token))
      .expect(404);
  });
});

describe('Prompt template integration', () => {
  let templateId: string;

  it('creates a template with variables and tags', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/templates')
      .set(authHeader(user.token))
      .send({
        title: 'Code reviewer',
        content: 'Review this {{language}} code:\n{{code}}',
        variables: [
          { name: 'language', description: 'Programming language', defaultValue: 'TypeScript' },
          { name: 'code' },
        ],
        category: 'Development',
        tags: ['code', 'review'],
      })
      .expect(201);
    expect(res.body.variables.length).toBe(2);
    expect(res.body.tags).toEqual(['code', 'review']);
    templateId = res.body.id;
  });

  it('lists, searches and filters templates', async () => {
    const byTag = await request(app.getHttpServer())
      .get('/api/templates?tag=code')
      .set(authHeader(user.token))
      .expect(200);
    expect(byTag.body.length).toBe(1);

    const byQuery = await request(app.getHttpServer())
      .get('/api/templates?q=reviewer')
      .set(authHeader(user.token))
      .expect(200);
    expect(byQuery.body.length).toBe(1);
  });

  it('toggles favorite and updates templates', async () => {
    await request(app.getHttpServer())
      .patch(`/api/templates/${templateId}`)
      .set(authHeader(user.token))
      .send({ isFavorite: true })
      .expect(200)
      .expect((res) => expect(res.body.isFavorite).toBe(true));

    const favorites = await request(app.getHttpServer())
      .get('/api/templates?favorite=true')
      .set(authHeader(user.token))
      .expect(200);
    expect(favorites.body.length).toBe(1);
  });

  it('prevents cross-user template access', async () => {
    await request(app.getHttpServer())
      .patch(`/api/templates/${templateId}`)
      .set(authHeader(other.token))
      .send({ title: 'stolen' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/api/templates/${templateId}`)
      .set(authHeader(other.token))
      .expect(404);
  });

  it('rejects invalid variable names', async () => {
    await request(app.getHttpServer())
      .post('/api/templates')
      .set(authHeader(user.token))
      .send({ title: 'Bad', content: 'x', variables: [{ name: '9bad' }] })
      .expect(400);
  });
});

describe('Admin dashboard integration & RBAC', () => {
  it('rejects admin endpoints for regular users (server-side authorization)', async () => {
    await request(app.getHttpServer())
      .get('/api/admin/users')
      .set(authHeader(user.token))
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/admin/usage')
      .set(authHeader(user.token))
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/admin/audit-logs')
      .set(authHeader(other.token))
      .expect(403);
  });

  it('allows admins to list users and update roles', async () => {
    const users = await request(app.getHttpServer())
      .get('/api/admin/users')
      .set(authHeader(admin.token))
      .expect(200);
    expect(users.body.total).toBeGreaterThanOrEqual(3);

    const target = users.body.items.find((u: { email: string }) => u.email === user.email);
    await request(app.getHttpServer())
      .patch(`/api/admin/users/${target.id}`)
      .set(authHeader(admin.token))
      .send({ role: 'ADMIN' })
      .expect(200);
    const refreshed = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(refreshed.role).toBe('ADMIN');
    await prisma.user.update({ where: { id: target.id }, data: { role: 'USER' } });
  });

  it('prevents self-demotion', async () => {
    const admins = await request(app.getHttpServer())
      .get('/api/admin/users?q=admin')
      .set(authHeader(admin.token))
      .expect(200);
    const self = admins.body.items.find((u: { id: string }) => u.id === admin.id);
    if (self) {
      await request(app.getHttpServer())
        .patch(`/api/admin/users/${admin.id}`)
        .set(authHeader(admin.token))
        .send({ role: 'USER' })
        .expect(403);
    }
  });

  it('exposes usage analytics, provider overview and abuse monitoring', async () => {
    const usage = await request(app.getHttpServer())
      .get('/api/admin/usage?days=7')
      .set(authHeader(admin.token))
      .expect(200);
    expect(usage.body).toHaveProperty('totalRequests');
    expect(usage.body).toHaveProperty('byModel');

    const providers = await request(app.getHttpServer())
      .get('/api/admin/providers')
      .set(authHeader(admin.token))
      .expect(200);
    expect(Array.isArray(providers.body)).toBe(true);

    const abuse = await request(app.getHttpServer())
      .get('/api/admin/abuse')
      .set(authHeader(admin.token))
      .expect(200);
    expect(abuse.body).toHaveProperty('failedMessages');
    expect(abuse.body).toHaveProperty('auditEventCount24h');
  });

  it('exposes audit logs with masking', async () => {
    const logs = await request(app.getHttpServer())
      .get('/api/admin/audit-logs')
      .set(authHeader(admin.token))
      .expect(200);
    expect(logs.body.items.length).toBeGreaterThan(0);
    for (const log of logs.body.items) {
      const serialized = JSON.stringify(log);
      expect(serialized).not.toMatch(/sk-[A-Za-z0-9]{16,}/);
    }
  });

  it('returns structured usage summary for the authenticated user', async () => {
    const summary = await request(app.getHttpServer())
      .get('/api/usage/summary?days=30')
      .set(authHeader(user.token))
      .expect(200);
    expect(summary.body).toHaveProperty('totalRequests');
    expect(summary.body).toHaveProperty('byDay');
  });

  it('supports full data export', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/users/me/export')
      .set(authHeader(user.token))
      .expect(200);
    expect(res.body.profile.email).toBe(user.email);
    expect(Array.isArray(res.body.conversations)).toBe(true);
    expect(Array.isArray(res.body.promptTemplates)).toBe(true);
  });
});
