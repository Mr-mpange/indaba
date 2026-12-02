import { mkdtemp, readFile, rm, symlink, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { BadRequestException } from '@nestjs/common';
import { PrivateStorageService } from './private-storage.service';

describe('PrivateStorageService', () => {
  let root: string;
  let service: PrivateStorageService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'mtc-private-storage-'));
    process.env.STORAGE_ROOT = root;
    service = new PrivateStorageService();
  });

  afterEach(async () => {
    delete process.env.STORAGE_ROOT;
    await rm(root, { recursive: true, force: true });
  });

  it('writes and removes a private object', async () => {
    const pdf = Buffer.from('%PDF-1.7\nreceipt');
    const stored = await service.put({ buffer: pdf, mimetype: 'application/pdf', originalname: 'receipt.pdf' });
    expect(await service.read(stored.objectKey)).toEqual(pdf);
    await expect(service.read(stored.objectKey, 'image/png')).rejects.toThrow('declared type');
    await service.remove(stored.objectKey);
    await expect(service.read(stored.objectKey)).rejects.toBeDefined();
  });

  it('rejects object keys outside the storage root', async () => {
    expect(() => service.read('../outside')).toThrow(BadRequestException);
    await expect(service.remove('../outside')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.put({ buffer: Buffer.from('%PDF-1.7\nreceipt'), mimetype: 'application/pdf', originalname: 'receipt.pdf' }, '../tenant')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('does not follow symlinks when reading or removing stored objects', async () => {
    const outside = join(tmpdir(), `mtc-storage-outside-${Date.now()}`);
    await writeFile(outside, 'private');
    const link = join(root, 'linked-object');
    await symlink(outside, link);
    await expect(service.read('linked-object')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.remove('linked-object')).rejects.toBeInstanceOf(BadRequestException);
    await rm(outside, { force: true });
  });

  it('rejects MIME-spoofed uploads', async () => {
    await expect(service.put({ buffer: Buffer.from('not a pdf'), mimetype: 'application/pdf', originalname: 'receipt.pdf' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('stores private voice objects only when the audio signature matches', async () => {
    const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.from('audio')]);
    const stored = await service.putVoice({ buffer: wav, mimetype: 'audio/wav', originalname: 'note.wav' });
    expect(stored.objectKey).toMatch(/^messages\/voices\//);
    expect(await service.read(stored.objectKey)).toEqual(wav);
    await expect(service.putVoice({ buffer: Buffer.from('not audio'), mimetype: 'audio/wav', originalname: 'note.wav' })).rejects.toBeInstanceOf(BadRequestException);
    await service.remove(stored.objectKey);
  });

  it('namespaces generated objects by organisation when a tenant is supplied', async () => {
    const pdf = Buffer.from('%PDF-1.7\nscoped');
    const stored = await service.put({ buffer: pdf, mimetype: 'application/pdf', originalname: 'receipt.pdf' }, 'org-123');
    expect(stored.objectKey).toMatch(/^org-123\/receipts\//);
    await service.remove(stored.objectKey);
  });
});
