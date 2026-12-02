import {
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../infra/prisma.service';
import { CryptoService } from '../../infra/crypto/crypto.service';
import { buildConfig, type AppConfig } from '../../config/configuration';
import { loadEnv } from '../../config/env';
import type { LoginInput, RegisterInput } from '@model-ui/shared';
import { SessionDto, UserDto } from '@model-ui/shared';
import { mapUserToDto, userSelect } from './user.mapper';

export interface RequestContext {
  ip: string | null;
  userAgent: string | null;
}

export interface AuthResult {
  accessToken: string;
  /** Opaque to clients: delivered only as an httpOnly cookie. */
  refreshToken: string;
  user: UserDto;
}

const BCRYPT_ROUNDS = 12;
export const REFRESH_COOKIE = 'modelui_refresh';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly config: AppConfig = buildConfig(loadEnv());

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly crypto: CryptoService,
  ) {}

  /* ── Registration & login ──────────────────────────────────────────────── */

  async register(input: RegisterInput, ctx: RequestContext): Promise<AuthResult> {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new ConflictException({
        code: 'EMAIL_TAKEN',
        message: 'An account with this email already exists',
      });
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name: input.name,
          email: input.email,
          passwordHash,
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
      const org = await tx.organization.create({
        data: {
          name: `${input.name}'s workspace`,
          plan: 'FREE',
          ownerId: created.id,
        },
      });
      await tx.user.update({
        where: { id: created.id },
        data: { organizationId: org.id },
      });
      await tx.organizationMember.create({
        data: { organizationId: org.id, userId: created.id, role: 'OWNER' },
      });
      return { ...created, organizationId: org.id };
    });

    this.logger.log(`User registered: ${user.email}`);
    return this.issueTokens(user, ctx, 'Initial device');
  }

  async login(input: LoginInput, ctx: RequestContext): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    // Uniform error + dummy compare to prevent user enumeration via timing.
    const hash = user?.passwordHash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
    const ok = await bcrypt.compare(input.password, hash).catch(() => false);
    if (!user || !ok || user.isDisabled) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    return this.issueTokens(user, ctx);
  }

  /* ── Refresh rotation ──────────────────────────────────────────────────── */

  async refresh(refreshToken: string | undefined, ctx: RequestContext): Promise<AuthResult> {
    if (!refreshToken) {
      throw new UnauthorizedException({ code: 'NO_REFRESH_TOKEN', message: 'No refresh token provided' });
    }

    let payload: { sub: string; sid: string };
    try {
      payload = await this.jwt.verifyAsync(refreshToken, {
        secret: this.config.env.JWT_REFRESH_SECRET,
      });
    } catch {
      throw new UnauthorizedException({ code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token is invalid or expired' });
    }

    const session = await this.prisma.session.findUnique({ where: { id: payload.sid } });
    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException({
        code: 'SESSION_INVALID',
        message: 'Session is no longer valid',
      });
    }

    // Rotation: the presented token must match the *current* token hash.
    // A mismatch means the token was already rotated (replay) → revoke all
    // sessions for this user as a breach response.
    if (!this.crypto.safeEqual(session.refreshTokenHash, this.crypto.hashToken(refreshToken))) {
      this.logger.warn(`Refresh token replay detected for session ${session.id} — revoking user sessions`);
      await this.prisma.session.updateMany({
        where: { userId: session.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException({
        code: 'SESSION_REPLAY',
        message: 'Session token reuse detected. All sessions have been revoked — please sign in again.',
      });
    }

    const user = await this.prisma.user.findUnique({ where: { id: session.userId } });
    if (!user || user.isDisabled) {
      throw new UnauthorizedException({ code: 'ACCOUNT_DISABLED_OR_MISSING', message: 'Account is no longer active' });
    }

    const tokens = await this.createTokens(user, session.id);
    await this.prisma.session.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: this.crypto.hashToken(tokens.refreshToken),
        lastUsedAt: new Date(),
        expiresAt: new Date(Date.now() + this.config.refreshTtlMs),
        ipAddress: ctx.ip,
        userAgent: ctx.userAgent,
      },
    });
    const userDto = (await this.getUserDto(user.id)) ?? mapUserToDto(user);
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, user: userDto };
  }

  private async issueTokens(
    user: User,
    ctx: RequestContext,
    deviceLabel?: string,
  ): Promise<AuthResult> {
    const session = await this.prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: 'pending',
        deviceLabel: deviceLabel ?? this.guessDeviceLabel(ctx.userAgent),
        ipAddress: ctx.ip,
        userAgent: ctx.userAgent,
        expiresAt: new Date(Date.now() + this.config.refreshTtlMs),
      },
    });
    const tokens = await this.createTokens(user, session.id);
    await this.prisma.session.update({
      where: { id: session.id },
      data: { refreshTokenHash: this.crypto.hashToken(tokens.refreshToken) },
    });
    const userDto = (await this.getUserDto(user.id)) ?? mapUserToDto(user);
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, user: userDto };
  }

  private async createTokens(
    user: User,
    sessionId: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, email: user.email, role: user.role, orgId: user.organizationId, sid: sessionId },
      {
        secret: this.config.env.JWT_ACCESS_SECRET,
        expiresIn: this.config.env.ACCESS_TOKEN_TTL,
      },
    );
    const refreshToken = await this.jwt.signAsync(
      { sub: user.id, sid: sessionId, jti: randomBytes(16).toString('hex') },
      {
        secret: this.config.env.JWT_REFRESH_SECRET,
        expiresIn: `${this.config.env.REFRESH_TOKEN_TTL_DAYS}d`,
      },
    );
    return { accessToken, refreshToken };
  }

  private guessDeviceLabel(ua: string | null): string {
    if (!ua) return 'Unknown device';
    const isMobile = /Mobile|Android|iPhone/i.test(ua);
    const browser = /Edg\//.test(ua)
      ? 'Edge'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser';
    return `${browser} (${isMobile ? 'mobile' : 'desktop'})`;
  }

  /* ── Logout & sessions ─────────────────────────────────────────────────── */

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    const session = await this.prisma.session.findUnique({
      where: { refreshTokenHash: this.crypto.hashToken(refreshToken) },
    });
    if (session) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
    }
  }

  async listSessions(userId: string, currentSessionId: string | undefined): Promise<SessionDto[]> {
    const sessions = await this.prisma.session.findMany({
      where: { userId, revokedAt: null },
      orderBy: { lastUsedAt: 'desc' },
    });
    return sessions
      .filter((s) => s.expiresAt > new Date())
      .map((s) => ({
        id: s.id,
        deviceLabel: s.deviceLabel,
        ip: s.ipAddress,
        userAgent: s.userAgent,
        createdAt: s.createdAt.toISOString(),
        lastUsedAt: s.lastUsedAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        current: s.id === currentSessionId,
      }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllOtherSessions(userId: string, currentSessionId: string | undefined): Promise<number> {
    const result = await this.prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
      },
      data: { revokedAt: new Date() },
    });
    return result.count;
  }

  /* ── Password reset ────────────────────────────────────────────────────── */

  async forgotPassword(email: string): Promise<{ token: string | null }> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    // Always look successful (no enumeration); token only exists for real users.
    if (!user || user.isDisabled) return { token: null };

    const token = randomBytes(32).toString('base64url');
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: this.crypto.hashToken(token),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    return { token };
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: this.crypto.hashToken(token) },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedException({
        code: 'INVALID_RESET_TOKEN',
        message: 'Reset link is invalid or has expired',
      });
    }
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
      this.prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      // Reset invalidates all sessions
      this.prisma.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    currentSessionId: string | undefined,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Not authenticated' });
    }
    const ok = await bcrypt.compare(currentPassword, user.passwordHash).catch(() => false);
    if (!ok) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Current password is incorrect',
      });
    }
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.session.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
        },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  /* ── Helpers for controllers ───────────────────────────────────────────── */

  async verifyPassword(userId: string, password: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return false;
    return bcrypt.compare(password, user.passwordHash).catch(() => false);
  }

  async getUserDto(userId: string): Promise<UserDto | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userSelect(),
    });
    return user ? mapUserToDto(user as User & { organization: { name: string } }) : null;
  }

  refreshCookieOptions(isProd: boolean) {
    return {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax' as const,
      path: '/api/auth',
      maxAge: this.config.refreshTtlMs,
    };
  }
}
