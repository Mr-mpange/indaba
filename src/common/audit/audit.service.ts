import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}
  record(input: { organisationId?: string; actorId?: string; action: string; resourceType: string; resourceId?: string; requestId?: string; metadata?: Prisma.InputJsonValue }, tx: Prisma.TransactionClient = this.prisma) {
    return tx.auditEvent.create({ data: input });
  }
}
