# Shopify Store Products, Variants & Pricing Scraper

Fast, zero-browser **Shopify Storefront Catalog & Pricing Intelligence Scraper** for e-commerce teams, competitor price monitors, dropshipping researchers, and AI agents (MCP-ready).

## Why Use This Actor?

- **Zero Browser Overhead (`<256 MB` RAM)**: Queries public Shopify JSON storefront endpoints (`/products.json` & `/collections/<handle>/products.json`) directly — up to 20× faster and cheaper than headless browser scrapers.
- **Built-In Pricing & Inventory Analytics**: Automatically computes `minPrice`, `maxPrice`, `compareAtMinPrice`, `discountPct`, `inStock`, `inStockVariants`, `totalVariants`, and SKU lists for every product.
- **Smart Filtering**: Filter by `inStockOnly`, `minDiscountPct`, `keywords`, or a specific `collectionHandle`.
- **Fair Pay-Per-Event Pricing**: **$0 start fee** and **$0 charged** on blocked/403/empty stores. Respects your Apify spending limit cleanly.
- **SSRF-Hardened & MCP-Ready**: Blocks private/local IP targets and includes a stdio MCP server (`scrape_shopify_products`).

## Example Input

```json
{
  "storeUrls": [
    "https://www.allbirds.com",
    "https://kith.com"
  ],
  "maxProductsPerStore": 25,
  "inStockOnly": false,
  "minDiscountPct": 0,
  "includeVariants": true
}
```

## Example Output Record

```json
{
  "storeDomain": "www.allbirds.com",
  "productId": "72849102839",
  "handle": "mens-wool-runners",
  "title": "Men's Wool Runners",
  "vendor": "Allbirds",
  "productType": "Shoes",
  "tags": ["running", "wool"],
  "minPrice": 98,
  "maxPrice": 98,
  "compareAtMinPrice": 110,
  "discountPct": 11,
  "inStock": true,
  "inStockVariants": 8,
  "totalVariants": 10,
  "skus": ["WR-M-9", "WR-M-10"],
  "productUrl": "https://www.allbirds.com/products/mens-wool-runners"
}
```

## Notes

- Works on any public Shopify storefront that exposes the standard `/products.json` catalog endpoint. Stores protected by strict WAF/403 rules or non-Shopify sites are skipped gracefully and logged in `RUN_SUMMARY` with `$0.00` billed.
