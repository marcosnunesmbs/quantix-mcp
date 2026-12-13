import { config } from '../config.js';
import { getRequestAuth, type RequestAuth } from './requestContext.js';

export class ApiClientError extends Error {
  constructor(public message: string, public status: number, public statusText: string) {
    super(message);
    this.name = 'ApiClientError';
  }
}

function resolveAuth(): RequestAuth | undefined {
  const ctxAuth = getRequestAuth();
  if (ctxAuth) return ctxAuth;
  if (config.QUANTIX_API_KEY) {
    return { type: 'apiKey', token: config.QUANTIX_API_KEY };
  }
  return undefined;
}

async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const baseUrl = config.QUANTIX_API_URL.replace(/\/+$/, '');
  const url = `${baseUrl}${endpoint}`;

  const auth = resolveAuth();
  if (!auth) {
    throw new ApiClientError(
      'No authentication credentials provided. Use OAuth Bearer token or x-api-key header.',
      401,
      'Unauthorized',
    );
  }

  const authHeader: Record<string, string> =
    auth.type === 'bearer'
      ? { Authorization: `Bearer ${auth.token}` }
      : { 'x-api-key': auth.token };

  const headers = {
    'Content-Type': 'application/json',
    ...authHeader,
    ...options.headers,
  };

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    throw new ApiClientError(
      `API request failed: ${response.status} ${response.statusText}`,
      response.status,
      response.statusText
    );
  }

  // Handle 204 No Content
  if (response.status === 204) {
    return {} as T;
  }

  return response.json();
}

export const apiClient = {
  get: <T>(endpoint: string) => apiFetch<T>(endpoint, { method: 'GET' }),
  post: <T>(endpoint: string, body: unknown) => 
    apiFetch<T>(endpoint, { method: 'POST', body: JSON.stringify(body) }),
  patch: <T>(endpoint: string, body: unknown = {}) => 
    apiFetch<T>(endpoint, { method: 'PATCH', body: JSON.stringify(body) }),
  put: <T>(endpoint: string, body: unknown) => 
    apiFetch<T>(endpoint, { method: 'PUT', body: JSON.stringify(body) }),
  delete: <T>(endpoint: string) => apiFetch<T>(endpoint, { method: 'DELETE' }),
};
