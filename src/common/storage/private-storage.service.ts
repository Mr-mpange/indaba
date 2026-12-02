import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { lstat, mkdir, readFile, realpath, unlink, writeFile } from 'fs/promises';
import { dirname, join, normalize, sep } from 'path';

const allowed = new Set(['image/jpeg', 'image/png', 'application/pdf']);
const voiceAllowed = new Set(['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm']);
const documentPrefixes = new Set(['invoices', 'quotations', 'contracts', 'purchase-orders', 'packing-lists', 'bills-of-lading', 'customs', 'supplier-certificates']);
function matchesDeclaredType(buffer: Buffer, mimetype: string) {
  if (mimetype === 'application/pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (mimetype === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mimetype === 'image/jpeg') return buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  return false;
}
function matchesVoiceType(buffer: Buffer, mimetype: string) {
  if (mimetype === 'audio/wav') return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE';
  if (mimetype === 'audio/ogg') return buffer.subarray(0, 4).toString('ascii') === 'OggS';
  if (mimetype === 'audio/webm') return buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (mimetype === 'audio/mpeg') return buffer.subarray(0, 3).toString('ascii') === 'ID3' || (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
  return false;
}
@Injectable()
export class PrivateStorageService {
  private readonly root = process.env.STORAGE_ROOT ?? join(process.cwd(), '.private-storage');
  private isInsideRoot(target: string) { const root = normalize(this.root); return target === root || target.startsWith(`${root}${sep}`); }
  private assertOrganisationId(organisationId?: string) {
    if (organisationId !== undefined && !/^[A-Za-z0-9_-]+$/.test(organisationId)) throw new BadRequestException('Invalid organisation id');
  }
  private resolveObjectKey(objectKey: string) {
    if (typeof objectKey !== 'string' || objectKey.length === 0 || objectKey.includes('\0') || objectKey.includes('\\') || objectKey.startsWith('/')) throw new BadRequestException('Invalid object key');
    const segments = objectKey.split('/');
    if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) throw new BadRequestException('Invalid object key');
    const target = normalize(join(this.root, objectKey));
    if (!this.isInsideRoot(target)) throw new BadRequestException('Invalid object key');
    return target;
  }
  private async assertStoredPath(target: string) {
    const root = await realpath(this.root);
    const resolved = await realpath(target);
    if (!(resolved === root || resolved.startsWith(`${root}${sep}`))) throw new BadRequestException('Invalid storage path');
    const metadata = await lstat(target);
    if (metadata.isSymbolicLink()) throw new BadRequestException('Symbolic links are not supported');
  }
  private async assertWritablePath(target: string) {
    const root = await realpath(this.root);
    const resolvedParent = await realpath(dirname(target));
    if (!(resolvedParent === root || resolvedParent.startsWith(`${root}${sep}`))) throw new BadRequestException('Invalid storage path');
  }
  assertDocumentContent(buffer: Buffer, mimetype: string) {
    if (!allowed.has(mimetype)) throw new BadRequestException('Unsupported document type');
    if (buffer.byteLength > 25 * 1024 * 1024) throw new BadRequestException('File exceeds the 25 MB limit');
    if (!matchesDeclaredType(buffer, mimetype)) throw new BadRequestException('File content does not match its declared type');
  }
  async put(file: { buffer: Buffer; mimetype: string; originalname: string }, organisationId?: string) {
    this.assertOrganisationId(organisationId);
    if (!allowed.has(file.mimetype)) throw new BadRequestException('Only JPEG, PNG and PDF receipts are supported');
    if (file.buffer.byteLength > 10 * 1024 * 1024) throw new BadRequestException('File exceeds the 10 MB limit');
    if (!matchesDeclaredType(file.buffer, file.mimetype)) throw new BadRequestException('File content does not match its declared type');
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const namespace = organisationId ? `${organisationId}/` : '';
    const objectKey = `${namespace}receipts/${new Date().toISOString().slice(0, 10)}/${randomUUID()}`;
    const target = this.resolveObjectKey(objectKey);
    await mkdir(join(this.root, namespace, 'receipts'), { recursive: true });
    await mkdir(join(this.root, namespace, 'receipts', new Date().toISOString().slice(0, 10)), { recursive: true });
    await this.assertWritablePath(target);
    await writeFile(target, file.buffer, { flag: 'wx', mode: 0o600 });
    return { objectKey, sha256, byteSize: file.buffer.byteLength, mimeType: file.mimetype, originalName: file.originalname };
  }
  async putDocument(file: { buffer: Buffer; mimetype: string; originalname: string }, classification: string, organisationId?: string) {
    this.assertOrganisationId(organisationId);
    this.assertDocumentContent(file.buffer, file.mimetype);
    const prefix = classification.trim().toLowerCase();
    if (!documentPrefixes.has(prefix)) throw new BadRequestException('Unsupported document classification');
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const day = new Date().toISOString().slice(0, 10);
    const namespace = organisationId ? `${organisationId}/` : '';
    const objectKey = `${namespace}${prefix}/${day}/${randomUUID()}`;
    const target = this.resolveObjectKey(objectKey);
    await mkdir(join(this.root, namespace, prefix, day), { recursive: true });
    await this.assertWritablePath(target);
    await writeFile(target, file.buffer, { flag: 'wx', mode: 0o600 });
    return { objectKey, sha256, byteSize: file.buffer.byteLength, mimeType: file.mimetype, originalName: file.originalname };
  }
  async putVoice(file: { buffer: Buffer; mimetype: string; originalname: string }, organisationId?: string) {
    this.assertOrganisationId(organisationId);
    if (!voiceAllowed.has(file.mimetype)) throw new BadRequestException('Unsupported voice message type');
    if (file.buffer.byteLength === 0 || file.buffer.byteLength > 25 * 1024 * 1024) throw new BadRequestException('Voice message must be between 1 byte and 25 MB');
    if (!matchesVoiceType(file.buffer, file.mimetype)) throw new BadRequestException('File content does not match its declared audio type');
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const day = new Date().toISOString().slice(0, 10);
    const namespace = organisationId ? `${organisationId}/` : '';
    const objectKey = `${namespace}messages/voices/${day}/${randomUUID()}`;
    const target = this.resolveObjectKey(objectKey);
    await mkdir(join(this.root, namespace, 'messages', 'voices', day), { recursive: true });
    await this.assertWritablePath(target);
    await writeFile(target, file.buffer, { flag: 'wx', mode: 0o600 });
    return { objectKey, sha256, byteSize: file.buffer.byteLength, mimeType: file.mimetype, originalName: file.originalname };
  }
  read(objectKey: string, expectedMimeType?: string) {
    const target = this.resolveObjectKey(objectKey);
    return this.readSafe(target, expectedMimeType);
  }
  private async readSafe(target: string, expectedMimeType?: string) {
    await this.assertStoredPath(target);
    const bytes = await readFile(target);
    if (expectedMimeType) this.assertDocumentContent(bytes, expectedMimeType);
    return bytes;
  }
  async remove(objectKey: string) {
    const target = this.resolveObjectKey(objectKey);
    try {
      await this.assertStoredPath(target);
      await unlink(target);
    } catch (error: any) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
}
