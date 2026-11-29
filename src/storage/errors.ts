/**
 * Generic G1 storage errors for local repositories (ADR-002, ADR-004).
 * Messages expose only fixed error codes and never raw health payloads or stack traces.
 */

export type StorageFailureCode =
  | 'storage.error.invalid'
  | 'storage.error.read'
  | 'storage.error.write'
  | 'storage.error.quota';

export class StorageOperationError extends Error {
  readonly code: StorageFailureCode;

  constructor(code: StorageFailureCode) {
    super(code);
    this.code = code;
    this.name =
      code === 'storage.error.quota'
        ? 'QuotaExceededError'
        : 'StorageOperationError';
  }
}

export function isStorageQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const maybe = err as { name?: unknown; code?: unknown; inner?: unknown };
  if (maybe.name === 'QuotaExceededError' || maybe.code === 22) {
    return true;
  }
  if (maybe.inner && typeof maybe.inner === 'object') {
    const inner = maybe.inner as { name?: unknown; code?: unknown };
    if (inner.name === 'QuotaExceededError' || inner.code === 22) {
      return true;
    }
  }
  return false;
}

export function toGenericStorageError(
  err: unknown,
  phase: 'read' | 'write',
): StorageOperationError {
  if (err instanceof StorageOperationError) {
    return err;
  }
  if (isStorageQuotaError(err)) {
    return new StorageOperationError('storage.error.quota');
  }
  return new StorageOperationError(
    phase === 'read' ? 'storage.error.read' : 'storage.error.write',
  );
}
