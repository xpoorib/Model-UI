import type { Role } from '@model-ui/shared';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: Role;
  organizationId: string | null;
  sessionId?: string;
}
