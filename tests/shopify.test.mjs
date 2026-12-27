import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStoreUrl, normalizeProduct, matchesFilters } from '../src/engine.mjs';
import { createRuntime } from '../src/runtime.mjs';
import { runActor } from '../src/main.mjs';
import { handleMcpRequest } from '../src/mcp-server.mjs';

test('normalizeStoreUrl normalizes domains and blocks private SSRF hosts', () => {
  assert.deepEqual(normalizeStoreUrl('allbirds.com'), {
    origin: 'https://allbirds.com',
    domain: 'allbirds.com',
  });
  assert.deepEqual(normalizeStoreUrl('https://kith.com/collections/all'), {
    origin: 'https://kith.com',
    domain: 'kith.com',
  });
  assert.throws(() => normalizeStoreUrl('http://127.0.0.1:8080'), /Blocked private/);
  assert.throws(() => normalizeStoreUrl('http://169.254.169.254/latest/meta-data'), /Blocked private/);
  assert.throws(() => normalizeStoreUrl('http://localhost/admin'), /Blocked private/);
});

test('normalizeProduct computes min/max price, discount percentage, and stock counts', () => {
  const product = normalizeProduct(
    {
      id: 1001,
      title: 'Wool Runner',
      handle: 'wool-runner',
      vendor: 'Allbirds',
      product_type: 'Shoes',
      tags: ['running', 'merino'],
      body_html: '<p>Soft &amp; <b>breathable</b> wool sneakers.</p>',
      images: [{ src: 'https://cdn.shopify.com/wool-runner.jpg' }],
      variants: [
        { id: 1, title: 'Size 9', sku: 'WR-9', price: '80.00', compare_at_price: '100.00', available: true },
        { id: 2, title: 'Size 10', sku: 'WR-10', price: '95.00', compare_at_price: null, available: false },
      ],
    },
    { origin: 'https://www.allbirds.com', domain: 'www.allbirds.com' }
  );

  assert.equal(product.minPrice, 80);
  assert.equal(product.maxPrice, 95);
  assert.equal(product.compareAtMinPrice, 100);
  assert.equal(product.discountPct, 20);
  assert.equal(product.inStock, true);
  assert.equal(product.inStockVariants, 1);
  assert.equal(product.totalVariants, 2);
  assert.deepEqual(product.skus, ['WR-9', 'WR-10']);
  assert.equal(product.bodyText, 'Soft & breathable wool sneakers.');
  assert.equal(matchesFilters(product, { inStockOnly: true, minDiscountPct: 15, keywords: ['merino'] }), true);
  assert.equal(matchesFilters(product, { minDiscountPct: 30 }), false);
});

test('runActor filters products, handles blocked stores gracefully, and enforces spending limits', async () => {
  const mockFetch = async (url) => {
    if (url.includes('blocked-store.com')) {
      return { ok: false, status: 403, json: async () => ({}) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        products: [
          {
            id: 1,
            title: 'Discount Jacket',
            handle: 'discount-jacket',
            vendor: 'Demo',
            variants: [{ id: 11, price: '50.00', compare_at_price: '100.00', available: true }],
          },
          {
            id: 2,
            title: 'Sold Out Jacket',
            handle: 'sold-out-jacket',
            vendor: 'Demo',
            variants: [{ id: 22, price: '70.00', compare_at_price: '100.00', available: false }],
          },
          {
            id: 3,
            title: 'Second Active Jacket',
            handle: 'second-jacket',
            vendor: 'Demo',
            variants: [{ id: 33, price: '60.00', compare_at_price: '100.00', available: true }],
          },
        ],
      }),
    };
  };

  const rt = await createRuntime({ mode: 'memory' });
  rt.setLocalSpendingLimit(1);

  const summary = await runActor({
    runtime: rt,
    fetchImpl: mockFetch,
    inputOverride: {
      storeUrls: ['https://demo-shop.com', 'https://blocked-store.com'],
      inStockOnly: true,
      minDiscountPct: 20,
      maxProductsPerStore: 10,
    },
  });

  assert.equal(summary.totalProductsMatched, 2);
  assert.equal(summary.pushedAndCharged, 1);
  assert.equal(summary.stoppedByLimit, true);
  assert.equal(summary.errors.length, 1);
  assert.equal(rt.getLocalDataset().length, 1);
});

test('MCP server exposes scrape_shopify_products', async () => {
  const res = await handleMcpRequest({ id: 1, method: 'tools/list' });
  assert.equal(res.result.tools[0].name, 'scrape_shopify_products');
});
