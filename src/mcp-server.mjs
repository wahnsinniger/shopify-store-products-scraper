import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { scrapeShopifyStores } from './engine.mjs';

export const MCP_TOOLS = [
  {
    name: 'scrape_shopify_products',
    description:
      'Scrape products, variant SKUs, stock availability, and compare-at discounts from public Shopify stores without a browser.',
    inputSchema: {
      type: 'object',
      properties: {
        storeUrls: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of public Shopify store URLs or domains (e.g. https://www.allbirds.com).',
        },
        collectionHandle: {
          type: 'string',
          description: 'Optional Shopify collection handle.',
        },
        maxProductsPerStore: {
          type: 'integer',
          default: 25,
        },
        inStockOnly: {
          type: 'boolean',
          default: false,
        },
        minDiscountPct: {
          type: 'integer',
          default: 0,
        },
        keywords: {
          type: 'array',
          items: { type: 'string' },
        },
      },
      required: ['storeUrls'],
    },
  },
];

export async function handleMcpRequest(msg, deps = {}) {
  const { id, method, params } = msg || {};

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'shopify-store-products-scraper-mcp', version: '0.1.0' },
      },
    };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS },
    };
  }

  if (method === 'tools/call') {
    if (params?.name !== 'scrape_shopify_products') {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${params?.name}` },
      };
    }
    const result = await scrapeShopifyStores(params?.arguments || {}, deps);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const res = await handleMcpRequest(req);
      if (req.id !== undefined) process.stdout.write(`${JSON.stringify(res)}\n`);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } })}\n`
      );
    }
  });
}
