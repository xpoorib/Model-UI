import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthController } from './auth.controller';
import { SessionsController } from './sessions.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [AuditModule],
  controllers: [AuthController, SessionsController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
