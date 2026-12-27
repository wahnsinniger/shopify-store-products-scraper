import net from 'node:net';

const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_USER_AGENT = 'Mozilla/5.0 (compatible; ShopifyCatalogBot/1.0; +https://apify.com/wahnsinniger/shopify-store-products-scraper)';
const PAGE_SIZE = 250;

export function isPrivateOrBlockedHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    if (parts[0] >= 224) return true;
  } else if (ipVersion === 6) {
    if (host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
      return true;
    }
  }
  if (!host.includes('.')) return true;
  return false;
}

export function normalizeStoreUrl(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) throw new Error('Empty store URL');
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const parsed = new URL(withProto);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`);
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error(`Blocked private or invalid host: ${parsed.hostname}`);
  }
  return {
    origin: `${parsed.protocol}//${parsed.host}`,
    domain: parsed.hostname.toLowerCase(),
  };
}

export function stripHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parsePrice(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number.parseFloat(String(value).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
}

export function normalizeProduct(raw, storeInfo, { includeVariants = true } = {}) {
  const rawVariants = Array.isArray(raw?.variants) ? raw.variants : [];
  const variants = rawVariants.map((v) => ({
    id: v?.id != null ? String(v.id) : '',
    title: String(v?.title || ''),
    sku: String(v?.sku || '').trim(),
    price: parsePrice(v?.price) ?? 0,
    compareAtPrice: parsePrice(v?.compare_at_price),
    available: Boolean(v?.available),
  }));

  const prices = variants.map((v) => v.price).filter((p) => Number.isFinite(p) && p >= 0);
  const comparePrices = variants
    .map((v) => v.compareAtPrice)
    .filter((p) => Number.isFinite(p) && p > 0);

  const minPrice = prices.length ? Math.min(...prices) : 0;
  const maxPrice = prices.length ? Math.max(...prices) : 0;
  const compareAtMinPrice = comparePrices.length ? Math.min(...comparePrices) : null;

  let discountPct = 0;
  for (const v of variants) {
    if (v.compareAtPrice && v.compareAtPrice > v.price && v.compareAtPrice > 0) {
      const pct = Math.round(((v.compareAtPrice - v.price) / v.compareAtPrice) * 100);
      if (pct > discountPct) discountPct = pct;
    }
  }

  const inStockVariants = variants.filter((v) => v.available).length;
  const totalVariants = variants.length;
  const inStock = inStockVariants > 0;
  const skus = [...new Set(variants.map((v) => v.sku).filter(Boolean))].slice(0, 10);

  const rawTags = Array.isArray(raw?.tags)
    ? raw.tags
    : typeof raw?.tags === 'string'
      ? raw.tags.split(',').map((t) => t.trim())
      : [];
  const tags = rawTags.filter(Boolean).slice(0, 30);

  const images = Array.isArray(raw?.images) ? raw.images : [];
  const imageUrl = images[0]?.src ? String(images[0].src) : '';
  const handle = String(raw?.handle || '').trim();
  const productUrl = handle ? `${storeInfo.origin}/products/${handle}` : storeInfo.origin;

  const item = {
    storeDomain: storeInfo.domain,
    productId: raw?.id != null ? String(raw.id) : '',
    handle,
    title: String(raw?.title || '').trim(),
    vendor: String(raw?.vendor || '').trim(),
    productType: String(raw?.product_type || '').trim(),
    tags,
    minPrice,
    maxPrice,
    compareAtMinPrice,
    discountPct,
    inStock,
    inStockVariants,
    totalVariants,
    skus,
    imageUrl,
    imagesCount: images.length,
    productUrl,
    publishedAt: String(raw?.published_at || ''),
    updatedAt: String(raw?.updated_at || ''),
    bodyText: stripHtml(raw?.body_html || '').slice(0, 1200),
  };

  if (includeVariants) {
    item.variants = variants;
  }
  return item;
}

export function matchesFilters(product, { inStockOnly = false, minDiscountPct = 0, keywords = [] } = {}) {
  if (inStockOnly && !product.inStock) return false;
  if (minDiscountPct > 0 && product.discountPct < minDiscountPct) return false;
  if (Array.isArray(keywords) && keywords.length > 0) {
    const haystack = [
      product.title,
      product.vendor,
      product.productType,
      ...(product.tags || []),
    ]
      .join(' ')
      .toLowerCase();
    const matched = keywords.some((kw) => {
      const needle = String(kw || '').trim().toLowerCase();
      return needle && haystack.includes(needle);
    });
    if (!matched) return false;
  }
  return true;
}

export async function fetchStoreProducts(storeRaw, options = {}) {
  const {
    collectionHandle = '',
    maxProductsPerStore = 25,
    inStockOnly = false,
    minDiscountPct = 0,
    keywords = [],
    includeVariants = true,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fetchImpl = fetch,
  } = options;

  const storeInfo = normalizeStoreUrl(storeRaw);
  const cleanCollection = String(collectionHandle || '').trim().replace(/^\/+|\/+$/g, '');
  const basePath = cleanCollection
    ? `/collections/${encodeURIComponent(cleanCollection)}/products.json`
    : '/products.json';

  const collected = [];
  const seenIds = new Set();
  const maxPages = Math.min(20, Math.ceil((maxProductsPerStore * 3) / PAGE_SIZE) + 1);

  for (let page = 1; page <= maxPages && collected.length < maxProductsPerStore; page += 1) {
    const limit = Math.min(PAGE_SIZE, Math.max(50, maxProductsPerStore - collected.length));
    const url = `${storeInfo.origin}${basePath}?limit=${limit}&page=${page}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let res;
    try {
      res = await fetchImpl(url, {
        method: 'GET',
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${storeInfo.domain}${basePath}`);
    }

    const data = await res.json();
    const batch = Array.isArray(data?.products) ? data.products : [];
    if (batch.length === 0) break;

    for (const raw of batch) {
      const idKey = raw?.id != null ? String(raw.id) : `${raw?.handle || ''}`;
      if (idKey && seenIds.has(idKey)) continue;
      if (idKey) seenIds.add(idKey);

      const normalized = normalizeProduct(raw, storeInfo, { includeVariants });
      if (matchesFilters(normalized, { inStockOnly, minDiscountPct, keywords })) {
        collected.push(normalized);
        if (collected.length >= maxProductsPerStore) break;
      }
    }

    if (batch.length < limit) break;
  }

  return {
    storeDomain: storeInfo.domain,
    products: collected,
  };
}

export async function scrapeShopifyStores(input = {}, deps = {}) {
  const storeUrls = Array.isArray(input.storeUrls) && input.storeUrls.length > 0
    ? input.storeUrls
    : ['https://www.allbirds.com', 'https://kith.com'];

  const perStore = {};
  const errors = [];
  const allProducts = [];

  for (const rawStore of storeUrls) {
    try {
      const { storeDomain, products } = await fetchStoreProducts(rawStore, {
        collectionHandle: input.collectionHandle || '',
        maxProductsPerStore: Number(input.maxProductsPerStore ?? 25),
        inStockOnly: Boolean(input.inStockOnly),
        minDiscountPct: Number(input.minDiscountPct ?? 0),
        keywords: Array.isArray(input.keywords) ? input.keywords : [],
        includeVariants: input.includeVariants !== false,
        timeoutMs: Number(input.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        fetchImpl: deps.fetchImpl || fetch,
      });
      perStore[storeDomain] = products.length;
      allProducts.push(...products);
    } catch (err) {
      errors.push({
        store: String(rawStore),
        error: err?.message || String(err),
      });
    }
  }

  return {
    products: allProducts,
    perStore,
    errors,
  };
}
