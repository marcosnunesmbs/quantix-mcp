import type { Request } from 'express';
import { config } from '../config.js';
import type { RequestAuth } from './requestContext.js';

export const OAUTH_SCOPE = 'quantix';

export function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(',')[0]?.trim() || undefined;
}

export function resolvePublicBaseUrl(req: Request): string {
  const proto = firstHeaderValue(req.headers['x-forwarded-proto']) || req.protocol || 'http';
  const host = firstHeaderValue(req.headers['x-forwarded-host']) || req.get('host') || 'localhost';
  return `${proto}://${host}`;
}

export function resolveResourceUrl(req: Request): string {
  if (config.MCP_PUBLIC_URL) {
    return normalizeUrl(config.MCP_PUBLIC_URL);
  }
  return `${resolvePublicBaseUrl(req)}/mcp`;
}

export function resolveResourceMetadataUrl(resourceUrl: string): string {
  const parsed = new URL(normalizeUrl(resourceUrl));
  const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
  return new URL(`/.well-known/oauth-protected-resource${path}`, parsed.origin).toString();
}

export function resolveAuthorizationServerUrl(): string {
  return normalizeUrl(config.OAUTH_ISSUER || config.QUANTIX_API_URL);
}

export function buildProtectedResourceMetadata(req: Request) {
  return {
    resource: resolveResourceUrl(req),
    authorization_servers: [resolveAuthorizationServerUrl()],
    scopes_supported: [OAUTH_SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'Quantix Personal Finance MCP',
  };
}

export function buildWwwAuthenticateHeader(
  metadataUrl: string,
  error?: { code: string; description: string },
): string {
  if (error) {
    return `Bearer error="${error.code}", error_description="${error.description}", resource_metadata="${metadataUrl}", scope="${OAUTH_SCOPE}"`;
  }
  return `Bearer resource_metadata="${metadataUrl}", scope="${OAUTH_SCOPE}"`;
}

export function extractRequestAuth(req: Request): RequestAuth | undefined {
  const apiKeyHeader = req.headers['x-api-key'] ?? req.headers['api-key'];
  if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim()) {
    return { type: 'apiKey', token: apiKeyHeader.trim() };
  }

  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    const token = match?.[1]?.trim();
    if (token) {
      // Legacy API-key-over-Bearer support without misclassifying JWTs
      if (token.startsWith('qtx_') && !token.includes('.')) {
        return { type: 'apiKey', token };
      }
      return { type: 'bearer', token };
    }
  }

  return undefined;
}

export type VerifyAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; description: string };

export async function verifyRequestAuth(auth: RequestAuth): Promise<VerifyAuthResult> {
  const apiBaseUrl = normalizeUrl(config.QUANTIX_API_URL);
  const headers: Record<string, string> =
    auth.type === 'bearer'
      ? { Authorization: `Bearer ${auth.token}` }
      : { 'x-api-key': auth.token };

  try {
    const response = await fetch(`${apiBaseUrl}/oauth/me`, {
      method: 'GET',
      headers,
    });

    if (response.ok) {
      return { ok: true };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: 401,
        description: 'Access token is invalid, expired, or revoked',
      };
    }

    return {
      ok: false,
      status: 503,
      description: 'Unable to reach Quantix authentication server',
    };
  } catch {
    return {
      ok: false,
      status: 503,
      description: 'Unable to reach Quantix authentication server',
    };
  }
}
