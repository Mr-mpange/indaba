import { ConfigService } from '@nestjs/config';
import { SecretBoxService } from './secret-box.service';

describe('SecretBoxService', () => {
  it('round-trips provider secrets without exposing plaintext storage', () => {
    const service = new SecretBoxService(new ConfigService({ APP_ENCRYPTION_KEY: '12345678901234567890123456789012' }));
    const encrypted = service.encrypt('provider-secret');
    expect(encrypted).not.toContain('provider-secret');
    expect(service.decrypt(encrypted)).toBe('provider-secret');
  });
});
