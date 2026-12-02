import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PrismaService } from '../../infra/prisma.service';
import type { AuthenticatedUser } from '../interfaces/authenticated-user';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: 'USER' | 'ADMIN';
  orgId: string | null;
  sid: string;
}

/**
 * Validates `Authorization: Bearer <access token>` against the configured
 * JWT secret, then confirms the user still exists and is enabled (single
 * indexed DB query). Registered as a global guard: routes opt out with
 * @Public(); role-based rules are enforced by RolesGuard.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<{
      headers: Record<string, unknown>;
      user?: AuthenticatedUser;
    }>();
    const header = req.headers['authorization'];
    const token =
      typeof header === 'string' && header.toLowerCase().startsWith('bearer ')
        ? header.slice(7).trim()
        : null;

    if (!token) {
      throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing access token' });
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException({
        code: 'TOKEN_EXPIRED_OR_INVALID',
        message: 'Access token is invalid or expired',
      });
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, organizationId: true, isDisabled: true },
    });
    if (!user || user.isDisabled) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_DISABLED_OR_MISSING',
        message: 'Account is no longer active',
      });
    }

    req.user = {
      id: user.id,
      email: user.email,
      role: user.role,
      organizationId: user.organizationId,
      sessionId: payload.sid,
    } satisfies AuthenticatedUser;
    return true;
  }
}
