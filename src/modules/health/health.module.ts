import { Controller, Get, Module } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
@Controller('health')
class HealthController {
  constructor(private readonly prisma: PrismaService) {}
  @Get() live() { return { status: 'ok', service: 'mtc-global-api', timestamp: new Date().toISOString() }; }
  @Get('ready') async ready() { await this.prisma.$queryRaw`SELECT 1`; return { status: 'ready' }; }
}
@Module({ controllers: [HealthController] }) export class HealthModule {}
