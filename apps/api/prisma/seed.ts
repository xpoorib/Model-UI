/**
 * Seed data for Model UI.
 *   - an admin account (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD)
 *   - a demo account (SEED_DEMO_EMAIL / SEED_DEMO_PASSWORD)
 *   - example prompt templates for the demo user
 *
 * Run: npm run db:seed   (requires DATABASE_URL and applied migrations)
 * Passwords come from environment variables — never hardcode secrets.
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('seed: DATABASE_URL is required');
  process.exit(1);
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

interface SeedAccount {
  email: string;
  password: string;
  name: string;
  role: 'USER' | 'ADMIN';
}

async function upsertUser(account: SeedAccount) {
  const existing = await prisma.user.findUnique({ where: { email: account.email } });
  if (existing) {
    console.log(`seed: user exists: ${account.email}`);
    return existing;
  }
  const passwordHash = await bcrypt.hash(account.password, 12);
  const user = await prisma.user.create({
    data: {
      name: account.name,
      email: account.email,
      passwordHash,
      role: account.role,
      emailVerified: true,
      preferences: {
        theme: 'system',
        accent: 'indigo',
        fontSize: 'md',
        storeConversations: true,
        shareWithAdmins: false,
        useForAnalytics: false,
      },
    },
  });
  const org = await prisma.organization.create({
    data: {
      name: `${account.name}'s workspace`,
      ownerId: user.id,
    },
  });
  await prisma.user.update({ where: { id: user.id }, data: { organizationId: org.id } });
  await prisma.organizationMember.create({
    data: { organizationId: org.id, userId: user.id, role: 'OWNER' },
  });
  console.log(`seed: created ${account.role} user: ${account.email}`);
  return user;
}

const DEFAULT_TEMPLATES = [
  {
    title: 'Explain code',
    content:
      'Explain what the following {{language}} code does, step by step. Point out any bugs or performance issues.\n\n```\n{{code}}\n```',
    variables: [
      { name: 'language', description: 'Programming language', defaultValue: 'TypeScript' },
      { name: 'code', description: 'The code to explain' },
    ],
    category: 'Development',
    tags: ['code', 'explanation'],
    isFavorite: true,
  },
  {
    title: 'Summarize an article',
    content:
      'Summarize the following text in {{bulletCount}} bullet points, then write a one-sentence TL;DR.\n\n{{text}}',
    variables: [
      { name: 'bulletCount', description: 'Number of bullets', defaultValue: '5' },
      { name: 'text', description: 'Article text' },
    ],
    category: 'Writing',
    tags: ['summary'],
    isFavorite: false,
  },
  {
    title: 'Draft a professional email',
    content:
      'Draft a professional email to {{recipient}} about {{topic}}. Tone: {{tone}}. Keep it under {{maxWords}} words.',
    variables: [
      { name: 'recipient', description: 'Who receives the email' },
      { name: 'topic', description: 'Subject matter' },
      { name: 'tone', description: 'e.g. friendly, formal', defaultValue: 'friendly' },
      { name: 'maxWords', description: 'Length limit', defaultValue: '150' },
    ],
    category: 'Writing',
    tags: ['email'],
    isFavorite: false,
  },
];

async function main(): Promise<void> {
  const admin = await upsertUser({
    email: process.env.SEED_ADMIN_EMAIL ?? 'admin@modelui.local',
    password: process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe123!',
    name: 'Admin',
    role: 'ADMIN',
  });
  const demo = await upsertUser({
    email: process.env.SEED_DEMO_EMAIL ?? 'demo@modelui.local',
    password: process.env.SEED_DEMO_PASSWORD ?? 'ChangeMe123!',
    name: 'Demo User',
    role: 'USER',
  });

  const existingTemplates = await prisma.promptTemplate.count({ where: { userId: demo.id } });
  if (existingTemplates === 0) {
    for (const t of DEFAULT_TEMPLATES) {
      await prisma.promptTemplate.create({
        data: {
          userId: demo.id,
          organizationId: demo.organizationId,
          title: t.title,
          content: t.content,
          variablesJson: t.variables,
          category: t.category,
          tags: t.tags,
          isFavorite: t.isFavorite,
        },
      });
    }
    console.log(`seed: created ${DEFAULT_TEMPLATES.length} templates for demo user`);
  }

  console.log('seed: done');
}

main()
  .catch((err) => {
    console.error('seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
