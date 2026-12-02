import { z } from 'zod';
import { preferencesSchema } from '@model-ui/shared';

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z
    .string()
    .min(10)
    .max(128)
    .regex(/[a-zA-Z]/, 'Password must contain a letter')
    .regex(/[0-9]/, 'Password must contain a number'),
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const sessionActionSchema = z.object({
  sessionId: z.string().cuid(),
});

export const revokeAllSchema = z.object({
  confirm: z.literal(true),
});
