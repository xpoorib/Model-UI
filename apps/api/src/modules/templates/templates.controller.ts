import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  createTemplateSchema,
  listTemplatesSchema,
  updateTemplateSchema,
  type CreateTemplateInput,
} from '@model-ui/shared';
import { z } from 'zod';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { TemplatesService } from './templates.service';

const cuidParam = z.object({ id: z.string().cuid() });

@ApiTags('templates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RateLimitGuard)
@Controller('templates')
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listTemplatesSchema))
    query: { q?: string; category?: string; tag?: string; favorite?: boolean },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.templates.list(user, query);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createTemplateSchema)) dto: CreateTemplateInput,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.templates.create(user, dto);
  }

  @Patch(':id')
  update(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @Body(new ZodValidationPipe(updateTemplateSchema)) dto: Partial<CreateTemplateInput>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.templates.update(user, params.id, dto);
  }

  @Delete(':id')
  async remove(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.templates.delete(user, params.id);
    return { ok: true };
  }
}
