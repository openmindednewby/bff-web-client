import type { InternalAxiosRequestConfig } from 'axios';

import { createBffAxiosClient } from './createBffAxiosClient';

function captureSent(): { sent: InternalAxiosRequestConfig[]; client: ReturnType<typeof createBffAxiosClient> } {
  const sent: InternalAxiosRequestConfig[] = [];
  const client = createBffAxiosClient({ timeoutMs: 1000 });
  client.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    sent.push(config);
    return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
  };
  return { sent, client };
}

describe('createBffAxiosClient', () => {
  it('with a FormData body holding a file, sends the FormData itself without the JSON content type', async () => {
    const { sent, client } = captureSent();
    const form = new FormData();
    form.append('selfie', new Blob(['img'], { type: 'image/png' }), 'selfie.png');

    await client.post('/upload', form);

    expect(sent[0].data).toBe(form);
    expect(String(sent[0].headers.getContentType() ?? '')).not.toContain('application/json');
  });

  it('with a plain object body, still sends JSON', async () => {
    const { sent, client } = captureSent();

    await client.post('/thing', { a: 1 });

    expect(sent[0].data).toBe('{"a":1}');
    expect(String(sent[0].headers.getContentType())).toContain('application/json');
  });
});
