import { assertSafeExternalEndpoint, assertSafeResolvedExternalEndpoint, assertSafeResolvedProviderEndpoint } from './network.rules';

describe('external endpoint SSRF rules', () => {
  it('rejects loopback, link-local and private endpoints', () => {
    for (const endpoint of ['http://localhost:8080', 'http://127.0.0.1:9000', 'http://169.254.169.254/latest', 'http://10.0.0.4', 'http://[::1]']) expect(() => assertSafeExternalEndpoint(endpoint)).toThrow();
  });
  it('allows public HTTPS endpoints without embedded credentials', () => {
    expect(assertSafeExternalEndpoint('https://api.example.com/v1').hostname).toBe('api.example.com');
    expect(() => assertSafeExternalEndpoint('https://user:pass@api.example.com')).toThrow();
  });

  it('rejects a public hostname that resolves to a private address before connection', async () => {
    const resolver = jest.fn().mockResolvedValue([{ address: '10.0.0.8', family: 4 }]);
    await expect(assertSafeResolvedExternalEndpoint('https://provider.example.com', resolver)).rejects.toThrow(/private|non-routable/);
  });

  it('allows explicit loopback providers but rejects rebinding to loopback', async () => {
    const localResolver = jest.fn().mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    await expect(assertSafeResolvedProviderEndpoint('http://127.0.0.1:11434', localResolver)).resolves.toBeDefined();
    const reboundResolver = jest.fn().mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    await expect(assertSafeResolvedProviderEndpoint('https://provider.example.com', reboundResolver)).rejects.toThrow(/private|non-routable/);
  });
});
