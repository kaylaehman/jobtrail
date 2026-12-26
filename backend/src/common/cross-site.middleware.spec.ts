import express, { json } from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { request } from 'http';
import { rejectCrossSiteWrites } from './cross-site.middleware';

describe('rejectCrossSiteWrites', () => {
  let server: Server;
  beforeAll((done) => {
    const app = express();
    app.use(rejectCrossSiteWrites(['http://localhost:3000']));
    app.use(json());
    app.all('/{*path}', (_req, res) => void res.send('ok'));
    server = app.listen(0, '127.0.0.1', done);
  });
  afterAll((done) => void server.close(done));

  // Raw http so the test controls Origin / Host / Sec-Fetch-Site, which fetch forbids.
  const send = (method: string, headers: Record<string, string>) =>
    new Promise<number>((resolve, reject) => {
      const { port } = server.address() as AddressInfo;
      request({ port, host: '127.0.0.1', method, headers }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }).on('error', reject).end();
    });

  it.each([
    ['cross-site page', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site', host: 'jobtrail.example' }],
    ['sibling subdomain', { origin: 'https://other.example', 'sec-fetch-site': 'same-site', host: 'jobtrail.example' }],
    ['foreign origin, no fetch metadata', { origin: 'https://evil.example', host: 'jobtrail.example' }],
    ['opaque origin', { origin: 'null', host: 'jobtrail.example' }],
    ['cross-site without an Origin', { 'sec-fetch-site': 'cross-site', host: 'jobtrail.example' }],
  ])('blocks a write from a %s', async (_name, headers) => {
    expect(await send('POST', headers)).toBe(403);
    expect(await send('DELETE', headers)).toBe(403);
  });

  it.each([
    ['the proxied app', { origin: 'https://jobtrail.example', 'sec-fetch-site': 'same-origin', host: 'backend' }],
    ['the allowlisted frontend', { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site', host: 'localhost:8000' }],
    // Plain-HTTP LAN: browsers omit Sec-Fetch-Site, and nginx's $host drops the port.
    ['plain-HTTP LAN access', { origin: 'http://192.168.1.5:3002', host: '192.168.1.5' }],
    ['a non-browser client', { host: 'localhost:8000' }],
  ])('allows a write from %s', async (_name, headers) => {
    expect(await send('POST', headers)).toBe(200);
  });

  it('never blocks reads', async () => {
    expect(await send('GET', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' })).toBe(200);
  });
});
