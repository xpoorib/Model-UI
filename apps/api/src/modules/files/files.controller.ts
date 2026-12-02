import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { RATE_LIMITS } from '@model-ui/shared';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RateLimit } from '../../common/decorators/rate-limit.decorator';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { FilesService } from './files.service';

const cuidParam = z.object({ id: z.string().cuid() });

@ApiTags('files')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RateLimitGuard)
@Controller('files')
export class FilesController {
  constructor(
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  @Post('upload')
  @RateLimit({ scope: 'upload', ...RATE_LIMITS.upload })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 21 * 1024 * 1024 } }))
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!file) {
      throw new BadRequestException({
        code: 'NO_FILE',
        message: 'No file was provided in the "file" field',
      });
    }
    const result = await this.files.upload(user.id, {
      originalname: file.originalname,
      buffer: file.buffer,
      mimetype: file.mimetype,
      size: file.size,
    });
    await this.audit.log('file.uploaded', 'file', result.id, {
      userId: user.id,
      organizationId: user.organizationId,
      metadata: { mimeType: result.mimeType, size: result.fileSize },
    });
    return result;
  }

  @Get(':id')
  async download(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const { record, stream } = await this.files.getForUser(user.id, params.id);
    res.setHeader('content-type', record.mimeType);
    res.setHeader('content-disposition', `inline; filename="${encodeURIComponent(record.fileName)}"`);
    res.setHeader('cache-control', 'private, max-age=3600');
    (stream as NodeJS.ReadableStream).pipe(res);
  }

  @Delete(':id')
  async remove(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.files.deleteForUser(user.id, params.id);
    return { ok: true };
  }
}
