import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  buildProtectedResourceMetadata,
  buildWwwAuthenticateHeader,
  extractRequestAuth,
  resolveResourceMetadataUrl,
  resolveResourceUrl,
  verifyRequestAuth,
} from './services/oauthAuth.js';
import { requestContext } from './services/requestContext.js';

export function createHttpApp(serverFactory: () => McpServer): express.Express {
  const app = express();
  app.use(express.json());

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.set({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers':
        'Content-Type, Authorization, x-api-key, api-key, mcp-session-id, mcp-protocol-version, Last-Event-ID',
      'Access-Control-Expose-Headers': 'WWW-Authenticate, mcp-session-id',
    });

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  });

  const metadataHandler = (req: Request, res: Response) => {
    res
      .status(200)
      .set('Cache-Control', 'public, max-age=3600')
      .json(buildProtectedResourceMetadata(req));
  };

  app.get('/.well-known/oauth-protected-resource', metadataHandler);
  app.get('/.well-known/oauth-protected-resource/mcp', metadataHandler);

  const mcpHandler = async (req: Request, res: Response) => {
    const auth = extractRequestAuth(req);
    const metadataUrl = resolveResourceMetadataUrl(resolveResourceUrl(req));

    if (!auth) {
      res.set('WWW-Authenticate', buildWwwAuthenticateHeader(metadataUrl));
      res.status(401).json({
        error: 'unauthorized',
        error_description:
          'Missing authentication. Authenticate via OAuth 2.1 Bearer token or provide x-api-key header.',
      });
      return;
    }

    const verification = await verifyRequestAuth(auth);
    if (!verification.ok) {
      if (verification.status === 401) {
        res.set(
          'WWW-Authenticate',
          buildWwwAuthenticateHeader(metadataUrl, {
            code: 'invalid_token',
            description: verification.description,
          }),
        );
        res.status(401).json({
          error: 'invalid_token',
          error_description: verification.description,
        });
        return;
      }

      res.status(503).json({
        error: 'server_error',
        error_description: verification.description,
      });
      return;
    }

    await requestContext.run({ auth }, async () => {
      const transport = new StreamableHTTPServerTransport({});
      const mcpServer = serverFactory();
      // Cast needed: exactOptionalPropertyTypes causes onclose incompatibility with Transport interface
      await mcpServer.connect(transport as never);
      await transport.handleRequest(req, res, req.body);
    });
  };

  app.get('/mcp', mcpHandler);
  app.post('/mcp', mcpHandler);
  app.delete('/mcp', mcpHandler);

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', transport: 'http' });
  });

  return app;
}
