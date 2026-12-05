import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CreateSubscriptionInput, UpdateSubscriptionInput, ConfirmSubscriptionInput } from '../types/schemas.js';
import { apiClient } from '../services/apiClient.js';
import { handleToolError } from '../utils/toolHelpers.js';

export function registerSubscriptionTools(server: McpServer) {
  server.registerTool(
    'create_subscription',
    {
      title: 'Create Subscription',
      description: 'Create a new subscription (recurring payment on a credit card)',
      inputSchema: CreateSubscriptionInput
    },
    async (args) => {
      try {
        const subscription = await apiClient.post('/subscriptions', args);
        return {
          content: [{ type: 'text', text: `Subscription created: ${JSON.stringify(subscription, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );

  server.registerTool(
    'get_subscriptions',
    {
      title: 'Get Subscriptions',
      description: 'List all subscriptions',
      inputSchema: z.object({})
    },
    async () => {
      try {
        const subscriptions = await apiClient.get('/subscriptions');
        return {
          content: [{ type: 'text', text: `Subscriptions: ${JSON.stringify(subscriptions, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );

  server.registerTool(
    'get_active_subscriptions',
    {
      title: 'Get Active Subscriptions',
      description: 'List all active subscriptions',
      inputSchema: z.object({})
    },
    async () => {
      try {
        const subscriptions = await apiClient.get('/subscriptions/active');
        return {
          content: [{ type: 'text', text: `Active subscriptions: ${JSON.stringify(subscriptions, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );

  server.registerTool(
    'get_subscription',
    {
      title: 'Get Subscription',
      description: 'Get a subscription by ID',
      inputSchema: z.object({ id: z.string() })
    },
    async ({ id }) => {
      try {
        const subscription = await apiClient.get(`/subscriptions/${id}`);
        return {
          content: [{ type: 'text', text: `Subscription: ${JSON.stringify(subscription, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );

  server.registerTool(
    'update_subscription',
    {
      title: 'Update Subscription',
      description: 'Update a subscription',
      inputSchema: UpdateSubscriptionInput
    },
    async ({ id, ...data }) => {
      try {
        const subscription = await apiClient.patch(`/subscriptions/${id}`, data);
        return {
          content: [{ type: 'text', text: `Subscription updated: ${JSON.stringify(subscription, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );

  server.registerTool(
    'deactivate_subscription',
    {
      title: 'Deactivate Subscription',
      description: 'Deactivate a subscription (soft delete)',
      inputSchema: z.object({ id: z.string() })
    },
    async ({ id }) => {
      try {
        const result = await apiClient.delete(`/subscriptions/${id}`);
        return {
          content: [{ type: 'text', text: `Subscription deactivated: ${JSON.stringify(result, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );

  server.registerTool(
    'delete_subscription_permanent',
    {
      title: 'Delete Subscription Permanently',
      description: 'Permanently delete a subscription',
      inputSchema: z.object({ id: z.string() })
    },
    async ({ id }) => {
      try {
        const result = await apiClient.delete(`/subscriptions/${id}/permanent`);
        return {
          content: [{ type: 'text', text: `Subscription permanently deleted: ${JSON.stringify(result, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );

  server.registerTool(
    'reactivate_subscription',
    {
      title: 'Reactivate Subscription',
      description: 'Reactivate a deactivated subscription',
      inputSchema: z.object({ id: z.string() })
    },
    async ({ id }) => {
      try {
        const subscription = await apiClient.patch(`/subscriptions/${id}/reactivate`, {});
        return {
          content: [{ type: 'text', text: `Subscription reactivated: ${JSON.stringify(subscription, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );

  server.registerTool(
    'get_pending_subscriptions',
    {
      title: 'Get Pending Subscriptions',
      description: 'List subscriptions awaiting confirmation for the current billing period (subscriptions with autoLaunch disabled). Use confirm_pending_subscription or ignore_pending_subscription to resolve them.',
      inputSchema: z.object({})
    },
    async () => {
      try {
        const subscriptions = await apiClient.get('/subscriptions/pending');
        return {
          content: [{ type: 'text', text: `Pending subscriptions: ${JSON.stringify(subscriptions, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );

  server.registerTool(
    'confirm_pending_subscription',
    {
      title: 'Confirm Pending Subscription',
      description: 'Confirm a pending subscription and create its transaction for the current billing period. Optionally override the due date and amount.',
      inputSchema: ConfirmSubscriptionInput
    },
    async ({ id, ...data }) => {
      try {
        const result = await apiClient.post(`/subscriptions/${id}/confirm`, data);
        return {
          content: [{ type: 'text', text: `Subscription confirmed: ${JSON.stringify(result, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );

  server.registerTool(
    'ignore_pending_subscription',
    {
      title: 'Ignore Pending Subscription',
      description: 'Ignore a pending subscription for the current month (no transaction is created).',
      inputSchema: z.object({ id: z.string().describe("ID da assinatura pendente (use get_pending_subscriptions)") })
    },
    async ({ id }) => {
      try {
        const result = await apiClient.post(`/subscriptions/${id}/ignore`, {});
        return {
          content: [{ type: 'text', text: `Subscription ignored for this month: ${JSON.stringify(result, null, 2)}` }]
        };
      } catch (error) {
        return handleToolError(error);
      }
    }
  );
}
