import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
// Use the generated index declaration explicitly. The package's default export
// declaration is empty in the locally installed Prisma client package.
import { PrismaClient } from '.prisma/client/index';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() { await this.$connect(); }
  async onModuleDestroy() { await this.$disconnect(); }
}
