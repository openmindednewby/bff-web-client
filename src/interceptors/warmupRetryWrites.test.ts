import { AxiosError } from 'axios';

import { registerWarmupRetryInterceptor } from './warmupRetryInterceptor';
import { createBffAxiosClient } from '../createBffAxiosClient';

import type { BffLogger } from '../types';
import type { AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios';

interface Reply {
  status: number;
  data?: unknown;
  headers?: Record<string, string>;
}

interface Harness {
  client: AxiosInstance;
  sent: InternalAxiosRequestConfig[];
  onWarmupRetry: jest.Mock;
}

const ORDERS = '/bff/api/shop/v1/orders';
const WRITE_METHODS = ['post', 'put', 'patch', 'delete'];
const GATEWAY_STATUSES = [502, 503, 504];
const OK: Reply = { status: 200, data: { id: 'order-1' } };
const REFUSED_BEFORE_FORWARDING: Reply = { status: 503, data: '', headers: { 'retry-after': '5' } };

const silentLogger: BffLogger = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };

function makeHarness(replies: Reply[]): Harness {
  const sent: InternalAxiosRequestConfig[] = [];
  const onWarmupRetry = jest.fn();
  const client = createBffAxiosClient({ timeoutMs: 1000 });
  client.defaults.adapter = (config): Promise<AxiosResponse> => {
    const reply = replies[sent.length];
    sent.push(config);
    const response = { statusText: '', headers: {}, data: '', ...reply, config } as AxiosResponse;
    return reply.status < 400
      ? Promise.resolve(response)
      : Promise.reject(new AxiosError(`HTTP ${reply.status}`, undefined, config, null, response));
  };
  registerWarmupRetryInterceptor(client, silentLogger, { sleep: () => Promise.resolve(), onWarmupRetry });
  return { client, sent, onWarmupRetry };
}

const writesByStatus = WRITE_METHODS.flatMap((method) => GATEWAY_STATUSES.map((status) => ({ method, status })));

describe('registerWarmupRetryInterceptor for writes', () => {
  it.each(writesByStatus)('with a $method answered $status, sends it once and rejects at once', async ({ method, status }) => {
    const { client, sent, onWarmupRetry } = makeHarness([{ status }, OK]);

    const outcome = client.request({ url: ORDERS, method, data: { amount: 10 } });

    await expect(outcome).rejects.toMatchObject({ response: { status } });
    expect(sent).toHaveLength(1);
    expect(onWarmupRetry).not.toHaveBeenCalled();
  });

  it.each([
    ['an empty string', ''],
    ['null', null],
    ['undefined', undefined],
  ])('with a 503 the BFF sends before forwarding and a body of %s, repeats the write', async (_label, data) => {
    const { client, sent } = makeHarness([{ ...REFUSED_BEFORE_FORWARDING, data }, OK]);

    const result = await client.post(ORDERS, { amount: 10 });

    expect(result.data).toEqual(OK.data);
    expect(sent.map((config) => config.data as unknown)).toEqual(['{"amount":10}', '{"amount":10}']);
  });

  it('with a refusal before forwarding and then a 502, stops after the second send', async () => {
    const { client, sent } = makeHarness([REFUSED_BEFORE_FORWARDING, { status: 502 }, OK]);

    const outcome = client.post(ORDERS, { amount: 10 });

    await expect(outcome).rejects.toMatchObject({ response: { status: 502 } });
    expect(sent).toHaveLength(2);
  });

  it.each<[string, Reply]>([
    ['the known code but no Retry-After, as verify-and-login sends after its upstream call', { status: 503, data: { code: 'UPSTREAM_UNAVAILABLE' } }],
    [
      'the known code and Retry-After, as a BFF endpoint sends when it fails part way',
      { status: 503, data: { code: 'UPSTREAM_UNAVAILABLE' }, headers: { 'retry-after': '5' } },
    ],
    ['Retry-After and the problem body of an API behind the BFF', { status: 503, data: { title: 'Order book moving' }, headers: { 'retry-after': '1' } }],
    ['a blank Retry-After', { status: 503, data: '', headers: { 'retry-after': ' ' } }],
    ['Retry-After on a 502', { status: 502, data: '', headers: { 'retry-after': '5' } }],
    ['Retry-After on a 504', { status: 504, data: '', headers: { 'retry-after': '5' } }],
  ])('with %s, sends the write once', async (_label, reply) => {
    const { client, sent } = makeHarness([reply, OK]);

    const outcome = client.post(ORDERS, { amount: 10 });

    await expect(outcome).rejects.toMatchObject({ response: { status: reply.status } });
    expect(sent).toHaveLength(1);
  });

  it.each(GATEWAY_STATUSES)('with an Idempotency-Key and a %s, repeats the write under the same key', async (status) => {
    const { client, sent } = makeHarness([{ status }, OK]);

    await client.post(ORDERS, { amount: 10 }, { headers: { 'idempotency-key': 'key-1' } });

    expect(sent.map((config) => config.headers.get('Idempotency-Key'))).toEqual(['key-1', 'key-1']);
  });

  it.each([
    ['blank', ' '],
    ['undefined', undefined],
  ])('with an Idempotency-Key that is %s, sends the write once', async (_label, key) => {
    const { client, sent } = makeHarness([{ status: 502 }, OK]);

    const outcome = client.post(ORDERS, { amount: 10 }, { headers: { 'Idempotency-Key': key } });

    await expect(outcome).rejects.toMatchObject({ response: { status: 502 } });
    expect(sent).toHaveLength(1);
  });
});

describe('registerWarmupRetryInterceptor for reads', () => {
  it.each(['get', 'head', 'options'])('with a %s answered 502 three times, repeats it until it succeeds', async (method) => {
    const { client, sent } = makeHarness([{ status: 502 }, { status: 503 }, { status: 504 }, OK]);

    const result = await client.request({ url: ORDERS, method });

    expect(result.status).toBe(200);
    expect(sent).toHaveLength(4);
  });
});
