import { fileURLToPath } from 'node:url';
import { scrapeShopifyStores } from './engine.mjs';
import { createRuntime } from './runtime.mjs';

export const EVENT_NAME = 'shopify-product';

export async function runActor({ runtime, inputOverride, fetchImpl } = {}) {
  const rt = runtime || (await createRuntime());
  await rt.init();

  const rawInput = inputOverride ?? (await rt.getInput()) ?? {};
  const storeUrls = Array.isArray(rawInput.storeUrls) && rawInput.storeUrls.length > 0
    ? rawInput.storeUrls
    : ['https://www.allbirds.com', 'https://kith.com'];

  rt.log.info('Starting Shopify Store Products, Variants & Pricing Scraper', {
    mode: rt.mode,
    isPpeActive: rt.isPpeActive(),
    storesCount: storeUrls.length,
  });

  const { products, perStore, errors } = await scrapeShopifyStores(
    { ...rawInput, storeUrls },
    { fetchImpl }
  );

  let pushedAndCharged = 0;
  let stoppedByLimit = false;

  for (const product of products) {
    const res = await rt.pushItemWithCharge(product, EVENT_NAME);
    if (res.limitReached) {
      stoppedByLimit = true;
      rt.log.warning('Stopping early because user spending limit was reached.', {
        pushedCount: pushedAndCharged,
        remainingItems: products.length - pushedAndCharged,
      });
      break;
    }
    if (res.pushed) pushedAndCharged += 1;
  }

  const summary = {
    actor: 'shopify-store-products-scraper',
    eventName: EVENT_NAME,
    isPpeActive: rt.isPpeActive(),
    storesRequested: storeUrls.length,
    totalProductsMatched: products.length,
    pushedAndCharged,
    stoppedByLimit,
    perStore,
    errors,
    finishedAt: new Date().toISOString(),
  };

  await rt.setValue('RUN_SUMMARY', summary);
  rt.log.info('Run complete', {
    pushedAndCharged,
    perStore,
    errorsCount: errors.length,
  });

  await rt.exit();
  return summary;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  runActor().catch((err) => {
    console.error('[FATAL]', err);
    process.exitCode = 1;
  });
}
