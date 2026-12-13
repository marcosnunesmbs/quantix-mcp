import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { createHttpApp } from '../src/httpApp.js';
import { getServer } from '../src/index.js';
import { mockFetch, resetMocks } from './setup.js';

interface TestResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function sendHttpRequest(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<TestResponse> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const req = http.request(
      url,
      {
        method: options.method ?? 'GET',
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

function makeJsonResponse(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => data,
  };
}

const MCP_HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json, text/event-stream',
};

const INITIALIZE_BODY = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'test-client', version: '1.0.0' },
  },
});

const CALL_GET_ACCOUNTS_BODY = JSON.stringify({
  jsonrpc: '2.0',
  id: 2,
  method: 'tools/call',
  params: {
    name: 'get_accounts',
    arguments: {},
  },
});

describe('MCP HTTP Server & OAuth 2.1 Resource Server', () => {
  let server: http.Server;
  let baseUrl: string;
  const mutableConfig = config as {
    QUANTIX_API_URL: string;
    QUANTIX_API_KEY?: string;
    OAUTH_ISSUER?: string;
    MCP_PUBLIC_URL?: string;
  };

  beforeAll(async () => {
    const app = createHttpApp(getServer);
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    resetMocks();
    mutableConfig.QUANTIX_API_URL = 'https://test-api.quantix.com';
    mutableConfig.QUANTIX_API_KEY = 'test-key';
    delete mutableConfig.OAUTH_ISSUER;
    delete mutableConfig.MCP_PUBLIC_URL;
  });

  it('serves RFC 9728 protected resource metadata honoring reverse proxy headers', async () => {
    const res = await sendHttpRequest(baseUrl, '/.well-known/oauth-protected-resource/mcp', {
      headers: {
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'mcp.quantix.example.com',
      },
    });

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=3600');
    expect(JSON.parse(res.body)).toEqual({
      resource: 'https://mcp.quantix.example.com/mcp',
      authorization_servers: ['https://test-api.quantix.com'],
      scopes_supported: ['quantix'],
      bearer_methods_supported: ['header'],
      resource_name: 'Quantix Personal Finance MCP',
    });
  });

  it('uses MCP_PUBLIC_URL and OAUTH_ISSUER when configured', async () => {
    mutableConfig.MCP_PUBLIC_URL = 'https://custom-mcp.example.com/mcp/';
    mutableConfig.OAUTH_ISSUER = 'https://auth.quantix.example.com/';

    const res = await sendHttpRequest(baseUrl, '/.well-known/oauth-protected-resource');

    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({
      resource: 'https://custom-mcp.example.com/mcp',
      authorization_servers: ['https://auth.quantix.example.com'],
    });
  });

  it('handles CORS preflight and exposes WWW-Authenticate and mcp-session-id', async () => {
    const res = await sendHttpRequest(baseUrl, '/mcp', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://inspector.modelcontextprotocol.io',
        'Access-Control-Request-Method': 'POST',
      },
    });

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(res.headers['access-control-expose-headers']).toContain('WWW-Authenticate');
    expect(res.headers['access-control-expose-headers']).toContain('mcp-session-id');
  });

  it('returns 401 with WWW-Authenticate resource_metadata when authentication is missing', async () => {
    const res = await sendHttpRequest(baseUrl, '/mcp', {
      method: 'POST',
      headers: {
        ...MCP_HEADERS,
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'mcp.quantix.example.com',
      },
      body: INITIALIZE_BODY,
    });

    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe(
      'Bearer resource_metadata="https://mcp.quantix.example.com/.well-known/oauth-protected-resource/mcp", scope="quantix"',
    );
    expect(JSON.parse(res.body)).toMatchObject({ error: 'unauthorized' });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('returns 401 invalid_token when /oauth/me rejects the Bearer token', async () => {
    mockFetch.mockResolvedValueOnce(makeJsonResponse({ message: 'Unauthorized' }, 401));

    const res = await sendHttpRequest(baseUrl, '/mcp', {
      method: 'POST',
      headers: {
        ...MCP_HEADERS,
        Authorization: 'Bearer revoked.jwt.token',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'mcp.quantix.example.com',
      },
      body: INITIALIZE_BODY,
    });

    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toContain('error="invalid_token"');
    expect(res.headers['www-authenticate']).toContain(
      'resource_metadata="https://mcp.quantix.example.com/.well-known/oauth-protected-resource/mcp"',
    );
    expect(JSON.parse(res.body)).toMatchObject({ error: 'invalid_token' });
    expect(mockFetch).toHaveBeenCalledWith(
      'https://test-api.quantix.com/oauth/me',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer revoked.jwt.token' },
      }),
    );
  });

  it('returns 503 when Quantix auth server is unreachable or returns 5xx', async () => {
    mockFetch.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    const res = await sendHttpRequest(baseUrl, '/mcp', {
      method: 'POST',
      headers: {
        ...MCP_HEADERS,
        Authorization: 'Bearer some.jwt.token',
      },
      body: INITIALIZE_BODY,
    });

    expect(res.status).toBe(503);
    expect(res.headers['www-authenticate']).toBeUndefined();
    expect(JSON.parse(res.body)).toMatchObject({ error: 'server_error' });
  });

  it('validates and forwards OAuth Bearer tokens to Quantix API tool calls', async () => {
    mockFetch
      .mockResolvedValueOnce(makeJsonResponse({ userId: 'u1', authType: 'oauth' }, 200))
      .mockResolvedValueOnce(makeJsonResponse([{ id: 'acc-1', name: 'Checking' }], 200));

    const res = await sendHttpRequest(baseUrl, '/mcp', {
      method: 'POST',
      headers: {
        ...MCP_HEADERS,
        Authorization: 'Bearer oauth.jwt.token',
      },
      body: CALL_GET_ACCOUNTS_BODY,
    });

    expect(res.status).toBe(200);
    expect(res.body).toContain('Checking');
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'https://test-api.quantix.com/oauth/me',
      expect.objectContaining({
        headers: { Authorization: 'Bearer oauth.jwt.token' },
      }),
    );
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      'https://test-api.quantix.com/accounts',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer oauth.jwt.token',
        }),
      }),
    );
    const secondCallHeaders = mockFetch.mock.calls[1]?.[1]?.headers as Record<string, string>;
    expect(secondCallHeaders['x-api-key']).toBeUndefined();
  });

  it('validates and forwards x-api-key headers to Quantix API tool calls', async () => {
    mockFetch
      .mockResolvedValueOnce(makeJsonResponse({ userId: 'u1', authType: 'api_key' }, 200))
      .mockResolvedValueOnce(makeJsonResponse([{ id: 'acc-2', name: 'Savings' }], 200));

    const res = await sendHttpRequest(baseUrl, '/mcp', {
      method: 'POST',
      headers: {
        ...MCP_HEADERS,
        'x-api-key': 'qtx_live_secret123',
      },
      body: CALL_GET_ACCOUNTS_BODY,
    });

    expect(res.status).toBe(200);
    expect(res.body).toContain('Savings');
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'https://test-api.quantix.com/oauth/me',
      expect.objectContaining({
        headers: { 'x-api-key': 'qtx_live_secret123' },
      }),
    );
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      'https://test-api.quantix.com/accounts',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-api-key': 'qtx_live_secret123',
        }),
      }),
    );
    const secondCallHeaders = mockFetch.mock.calls[1]?.[1]?.headers as Record<string, string>;
    expect(secondCallHeaders['Authorization']).toBeUndefined();
  });

  it('treats legacy Bearer qtx_* tokens as API keys', async () => {
    mockFetch
      .mockResolvedValueOnce(makeJsonResponse({ userId: 'u1', authType: 'api_key' }, 200))
      .mockResolvedValueOnce(makeJsonResponse([], 200));

    const res = await sendHttpRequest(baseUrl, '/mcp', {
      method: 'POST',
      headers: {
        ...MCP_HEADERS,
        Authorization: 'Bearer qtx_live_legacy999',
      },
      body: CALL_GET_ACCOUNTS_BODY,
    });

    expect(res.status).toBe(200);
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'https://test-api.quantix.com/oauth/me',
      expect.objectContaining({
        headers: { 'x-api-key': 'qtx_live_legacy999' },
      }),
    );
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      'https://test-api.quantix.com/accounts',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-api-key': 'qtx_live_legacy999',
        }),
      }),
    );
  });

  it('serves /health without authentication', async () => {
    const res = await sendHttpRequest(baseUrl, '/health');

    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ status: 'ok', transport: 'http' });
  });
});
