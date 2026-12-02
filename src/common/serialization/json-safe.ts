let installed = false;

/**
 * Prisma uses bigint for minor-unit monetary fields. Express serializes response
 * bodies with JSON.stringify, which otherwise throws on an unconverted bigint.
 * Keep this boundary explicit and deterministic; callers may still project
 * sensitive fields or format values differently before reaching it.
 */
export function installJsonSafeSerialization() {
  if (installed) return;
  Object.defineProperty(BigInt.prototype, 'toJSON', {
    configurable: true,
    value: function toJSON(this: bigint) { return this.toString(); },
  });
  installed = true;
}

