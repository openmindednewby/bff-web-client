import { handleResponseError } from './errorClassifierInterceptor';

import type { BffLogger } from '../types';
import type { AxiosError } from 'axios';

function makeLogger(): jest.Mocked<BffLogger> {
  return { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
}

function makeAxiosError(overrides: Record<string, unknown>): AxiosError {
  return {
    isAxiosError: true,
    message: 'canceled',
    config: { url: '/api/applicants', method: 'get' },
    ...overrides,
  } as unknown as AxiosError;
}

describe('handleResponseError', () => {
  it.each([
    ['an ERR_CANCELED code', { code: 'ERR_CANCELED', name: 'CanceledError' }],
    ['a CanceledError name', { name: 'CanceledError' }],
    ['an AbortError name', { name: 'AbortError' }],
    ['the axios __CANCEL__ flag', { __CANCEL__: true }],
  ])('with %s, rejects with the original error without a warning', async (_label, overrides) => {
    const logger = makeLogger();
    const error = makeAxiosError(overrides);

    const outcome = handleResponseError(error, logger);

    await expect(outcome).rejects.toBe(error);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('with a plain AbortError that is not an axios error, rejects with it without a warning', async () => {
    const logger = makeLogger();
    const error = Object.assign(new Error('aborted'), { name: 'AbortError' });

    const outcome = handleResponseError(error, logger);

    await expect(outcome).rejects.toBe(error);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('with a timeout (ECONNABORTED), still logs the warning', async () => {
    const logger = makeLogger();
    const error = makeAxiosError({ code: 'ECONNABORTED', message: 'timeout of 1000ms exceeded' });

    const outcome = handleResponseError(error, logger);

    await expect(outcome).rejects.toBe(error);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
