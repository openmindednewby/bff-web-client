import type { AxiosRequestConfig, AxiosResponse } from 'axios';

const READ_METHODS: readonly string[] = ['GET', 'HEAD', 'OPTIONS'];
const DEFAULT_METHOD = 'GET';
const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';
const RETRY_AFTER_HEADER = 'retry-after';
const SERVICE_UNAVAILABLE = 503;

function hasHeader(headers: object | undefined, name: string): boolean {
  return Object.entries(headers ?? {}).some(
    ([key, value]) => key.toLowerCase() === name && typeof value === 'string' && value.trim() !== '',
  );
}

function isEmptyBody(data: unknown): boolean {
  return data === undefined || data === null || data === '';
}

function isRefusedBeforeForwarding(response: AxiosResponse): boolean {
  return (
    response.status === SERVICE_UNAVAILABLE &&
    hasHeader(response.headers, RETRY_AFTER_HEADER) &&
    isEmptyBody(response.data)
  );
}

/** True for a read, a request with an Idempotency-Key, or a 503 with Retry-After and no body (the BFF did not forward it). */
export function isSafeToRepeat(request: AxiosRequestConfig, response: AxiosResponse): boolean {
  const method = (request.method ?? DEFAULT_METHOD).toUpperCase();
  return (
    READ_METHODS.includes(method) ||
    hasHeader(request.headers, IDEMPOTENCY_KEY_HEADER) ||
    isRefusedBeforeForwarding(response)
  );
}
