import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ProvidersModule } from '../providers/providers.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { StreamRegistry } from './stream-registry';

@Module({
  imports: [AuditModule, ProvidersModule, ConversationsModule],
  controllers: [ChatController],
  providers: [ChatService, StreamRegistry],
  exports: [ChatService, StreamRegistry],
})
export class ChatModule {}
