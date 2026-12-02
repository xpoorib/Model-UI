import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'is_public';

/** Marks a route as publicly accessible (skips JWT auth). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
