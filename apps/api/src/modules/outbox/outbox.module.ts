import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { OutboxWorker } from './outbox-worker.service.js';
import { OutboxService } from './outbox.service.js';

/** Global: any module enqueues side effects; handlers register with @OutboxHandler(topic). */
@Global()
@Module({
  imports: [DiscoveryModule],
  providers: [OutboxService, OutboxWorker],
  exports: [OutboxService, OutboxWorker],
})
export class OutboxModule {}
