import { BadRequestException, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class SecretBoxService {
  private readonly key: Buffer;
  constructor(config: ConfigService) {
    const raw = config.get<string>('APP_ENCRYPTION_KEY');
    if (!raw || raw.length < 32) throw new Error('APP_ENCRYPTION_KEY must be at least 32 characters');
    this.key = Buffer.from(raw.slice(0, 32));
  }
  encrypt(value: string) { const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', this.key, iv); const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]); return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`; }
  decrypt(value: string) { try { const [iv, tag, encrypted] = value.split('.'); const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url')); decipher.setAuthTag(Buffer.from(tag, 'base64url')); return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8'); } catch { throw new BadRequestException('Unable to decrypt provider secret'); } }
}
