import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';
@Injectable()
export class OutboxService {
  constructor(private readonly prisma: PrismaService) {}
  enqueue(data: { organisationId?: string; eventType: string; aggregateType: string; aggregateId: string; payload: Prisma.InputJsonValue }, tx: Prisma.TransactionClient = this.prisma) {
    return tx.outboxEvent.create({ data });
  }
}
