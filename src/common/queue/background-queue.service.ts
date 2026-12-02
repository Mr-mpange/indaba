import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { Queue, Worker } from 'bullmq';

export type QueueDispatchResult = { status: 'ENQUEUED' | 'AWAITING_ACTIVATION' | 'FAILED'; jobId: string; queue?: string; error?: string };
export const queueFamilies = ['receipt-processing', 'document-extraction', 'embedding-generation', 'notifications', 'report-generation', 'ai-tasks', 'integration-sync'] as const;
export function queueFamilyForKind(kind: string) { const normalized = kind.trim().toUpperCase(); if (normalized === 'RECEIPT_EXTRACTION') return 'receipt-processing'; if (normalized === 'DOCUMENT_INDEX' || normalized === 'DOCUMENT_EXTRACTION') return 'document-extraction'; if (normalized === 'DOCUMENT_EMBEDDING') return 'embedding-generation'; if (normalized === 'REPORT_EXPORT') return 'report-generation'; if (normalized === 'NOTIFICATION') return 'notifications'; if (normalized === 'AI_TASK') return 'ai-tasks'; if (normalized === 'INTEGRATION_SYNC') return 'integration-sync'; return 'ai-tasks'; }
export function queueJobId(jobId: string, attempt = 0) { return `processing-job:${jobId}:attempt:${Math.max(0, attempt)}`; }

@Injectable()
export class BackgroundQueueService implements OnModuleDestroy {
  private readonly queueName = 'mtc-global-processing';
  private readonly queues = new Map<string, Queue>();
  private readonly workers: Worker[] = [];
  private connection?: any;
  constructor(private readonly config: ConfigService, private readonly prisma: PrismaService) {
    const redisUrl = this.config.get<string>('REDIS_URL')?.trim();
    if (redisUrl) {
      try {
        const parsed = new URL(redisUrl); const database = parsed.pathname && parsed.pathname !== '/' ? Number(parsed.pathname.slice(1)) : undefined;
        if (!['redis:', 'rediss:'].includes(parsed.protocol) || !parsed.hostname || (database !== undefined && (!Number.isInteger(database) || database < 0))) return;
        const connection = { host: parsed.hostname, port: Number(parsed.port || 6379), ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}), ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}), ...(database === undefined ? {} : { db: database }), ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}) } as any;
        this.connection = connection;
        for (const family of queueFamilies) this.queues.set(family, new Queue(`mtc-global-${family}`, { connection, defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 1000, removeOnFail: 1000 } }));
      } catch { /* malformed Redis configuration remains awaiting activation */ }
    }
  }
  isConfigured() { return this.queues.size === queueFamilies.length; }
  async dispatchPending(organisationId: string, limit = 50) {
    const jobs = await this.prisma.processingJob.findMany({ where: { organisationId, status: { in: ['PENDING', 'RETRY_WAIT'] }, availableAt: { lte: new Date() } }, orderBy: { createdAt: 'asc' }, take: Math.min(100, Math.max(1, limit)), select: { id: true, kind: true, attempts: true } });
    const results: QueueDispatchResult[] = [];
    for (const job of jobs) results.push(await this.dispatch(job.id, job.kind, organisationId, job.attempts));
    return { configured: this.isConfigured(), inspected: jobs.length, dispatched: results.filter(result => result.status === 'ENQUEUED').length, awaitingActivation: results.filter(result => result.status === 'AWAITING_ACTIVATION').length, failed: results.filter(result => result.status === 'FAILED').length, jobs: results };
  }
  async dispatch(jobId: string, kind: string, organisationId?: string, attempt = 0): Promise<QueueDispatchResult> {
    const family = this.isConfigured() ? queueFamilyForKind(kind) : this.queueName; const queue = this.queues.get(family);
    if (!queue) return { status: 'AWAITING_ACTIVATION', jobId, queue: family };
    try { await queue.add(kind, { jobId, organisationId, attempt }, { jobId: queueJobId(jobId, attempt) }); return { status: 'ENQUEUED', jobId, queue: family }; } catch (error) { return { status: 'FAILED', jobId, queue: family, error: error instanceof Error ? error.message : 'Queue dispatch failed' }; }
  }
  registerProcessor(processor: (jobId: string, organisationId: string, kind: string) => Promise<unknown>) {
    if (!this.isConfigured() || this.workers.length) return;
    for (const family of queueFamilies) {
      const queue = this.queues.get(family)!;
      this.workers.push(new Worker(queue.name, async job => processor(String(job.data.jobId), String(job.data.organisationId), job.name), { connection: { ...this.connection, maxRetriesPerRequest: null } }));
    }
  }
  async health() {
    if (!this.isConfigured()) return { configured: false, status: 'AWAITING_ACTIVATION', queue: this.queueName };
    try { const counts = await Promise.all(queueFamilies.map(async family => [family, await this.queues.get(family)!.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed')] as const)); return { configured: true, status: 'CONNECTED', queues: Object.fromEntries(counts) }; } catch (error) { return { configured: true, status: 'FAILED', queue: this.queueName, error: error instanceof Error ? error.message : 'Queue health check failed' }; }
  }
  async onModuleDestroy() { await Promise.all(this.workers.map(worker => worker.close())); await Promise.all([...this.queues.values()].map(queue => queue.close())); }
}
