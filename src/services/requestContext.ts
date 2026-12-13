import { AsyncLocalStorage } from 'async_hooks';

export type RequestAuth =
  | { type: 'bearer'; token: string }
  | { type: 'apiKey'; token: string };

export interface RequestContext {
  auth?: RequestAuth;
  apiKey?: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function getRequestAuth(): RequestAuth | undefined {
  const store = requestContext.getStore();
  if (store?.auth) return store.auth;
  if (store?.apiKey) return { type: 'apiKey', token: store.apiKey };
  return undefined;
}

export function getRequestApiKey(): string | undefined {
  const store = requestContext.getStore();
  if (store?.apiKey) return store.apiKey;
  if (store?.auth?.type === 'apiKey') return store.auth.token;
  return undefined;
}
