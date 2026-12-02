import {
  BadRequestException,
  type ArgumentMetadata,
  type PipeTransform,
} from '@nestjs/common';
import type { ZodType, ZodTypeDef } from 'zod';

/**
 * Validates and transforms incoming payloads with a shared Zod schema.
 * Body/query are re-parsed: the handler receives the *typed, coerced* value.
 */
export class ZodValidationPipe<Output, Input = Output>
  implements PipeTransform<unknown, Output>
{
  constructor(private readonly schema: ZodType<Output, ZodTypeDef, Input>) {}

  transform(value: unknown, _metadata: ArgumentMetadata): Output {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const issues = result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      }));
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: `Invalid request: ${issues.map((i) => `${i.path || 'body'}: ${i.message}`).join('; ')}`,
        details: issues,
      });
    }
    return result.data;
  }
}
