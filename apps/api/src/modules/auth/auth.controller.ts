import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  forgotPasswordSchema,
  loginSchema,
  RATE_LIMITS,
  registerSchema,
  resetPasswordSchema,
  type LoginInput,
  type RegisterInput,
} from '@model-ui/shared';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RateLimit } from '../../common/decorators/rate-limit.decorator';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { clientIp } from '../../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { buildConfig } from '../../config/configuration';
import { loadEnv } from '../../config/env';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { AuthService, REFRESH_COOKIE, type RequestContext } from './auth.service';
import { changePasswordSchema } from './auth.schemas';

@ApiTags('auth')
@Controller('auth')
@UseGuards(RateLimitGuard)
export class AuthController {
  private readonly cfg = buildConfig(loadEnv());

  constructor(
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  private ctx(req: Request): RequestContext {
    return {
      ip: clientIp(req),
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    };
  }

  /** Moves the refresh token into an httpOnly cookie; body carries access token only. */
  private stripRefresh(result: { accessToken: string; refreshToken: string; user: unknown }, res: Response) {
    res.cookie(REFRESH_COOKIE, result.refreshToken, this.auth.refreshCookieOptions(this.cfg.isProd));
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('register')
  @Public()
  @RateLimit({ scope: 'auth', ...RATE_LIMITS.auth })
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body(new ZodValidationPipe(registerSchema)) dto: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.register(dto, this.ctx(req));
    await this.audit.log('auth.register', 'user', result.user.id, {
      userId: result.user.id,
      organizationId: result.user.organizationId,
      req,
    });
    return this.stripRefresh(result, res);
  }

  @Post('login')
  @Public()
  @RateLimit({ scope: 'auth', ...RATE_LIMITS.auth })
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) dto: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.login(dto, this.ctx(req));
    await this.audit.log('auth.login', 'user', result.user.id, {
      userId: result.user.id,
      organizationId: result.user.organizationId,
      req,
    });
    return this.stripRefresh(result, res);
  }

  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookieToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    const result = await this.auth.refresh(cookieToken, this.ctx(req));
    return this.stripRefresh(result, res);
  }

  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const cookieToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    await this.auth.logout(cookieToken);
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
  }

  @Post('forgot-password')
  @Public()
  @RateLimit({ scope: 'auth', ...RATE_LIMITS.auth })
  @HttpCode(HttpStatus.OK)
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema)) dto: { email: string },
  ) {
    const { token } = await this.auth.forgotPassword(dto.email);
    if (token && this.cfg.env.DEV_EXPOSE_RESET_TOKENS) {
      return { ok: true, devToken: token };
    }
    return { ok: true };
  }

  @Post('reset-password')
  @Public()
  @RateLimit({ scope: 'auth', ...RATE_LIMITS.auth })
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema)) dto: { token: string; password: string },
  ) {
    await this.auth.resetPassword(dto.token, dto.password);
    return { ok: true };
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Body(new ZodValidationPipe(changePasswordSchema))
    dto: { currentPassword: string; newPassword: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.auth.changePassword(user.id, dto.currentPassword, dto.newPassword, user.sessionId);
    return { ok: true };
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.getUserDto(user.id);
  }
}
