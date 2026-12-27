import fs from 'node:fs/promises';
import path from 'node:path';

export async function createRuntime({ mode = 'auto' } = {}) {
  let apifyModule = null;
  if (mode !== 'local') {
    try {
      apifyModule = await import('apify');
    } catch {
      apifyModule = null;
    }
  }

  const useCloud = Boolean(apifyModule?.Actor && (process.env.APIFY_IS_AT_HOME === '1' || mode === 'cloud'));

  if (useCloud) {
    const { Actor, log } = apifyModule;
    return {
      mode: 'apify-cloud',
      log,
      async init() {
        await Actor.init();
      },
      async getInput() {
        return (await Actor.getInput()) || {};
      },
      isPpeActive() {
        return Boolean(Actor.getChargingManager?.()?.getPricingInfo?.()?.isPayPerEvent);
      },
      async pushItemWithCharge(item, eventName) {
        if (this.isPpeActive()) {
          const chargeResult = await Actor.pushData(item, eventName);
          const limitReached = Boolean(
            chargeResult?.eventChargeLimitReached || (chargeResult?.chargedCount ?? 0) < 1
          );
          return { pushed: !limitReached, limitReached };
        }
        await Actor.pushData(item);
        return { pushed: true, limitReached: false };
      },
      async setValue(key, value) {
        await Actor.setValue(key, value);
      },
      async exit() {
        await Actor.exit();
      },
    };
  }

  const dataset = [];
  const kvStore = new Map();
  let chargedCount = 0;
  let maxChargeItems = Infinity;

  const log = {
    info: (msg, meta) => console.log(`[INFO] ${msg}`, meta ? JSON.stringify(meta) : ''),
    warning: (msg, meta) => console.warn(`[WARN] ${msg}`, meta ? JSON.stringify(meta) : ''),
    error: (msg, meta) => console.error(`[ERROR] ${msg}`, meta ? JSON.stringify(meta) : ''),
  };

  return {
    mode: 'local-simulator',
    log,
    setLocalSpendingLimit(maxItems) {
      maxChargeItems = maxItems;
    },
    getLocalDataset() {
      return dataset;
    },
    getLocalKv(key) {
      return kvStore.get(key);
    },
    async init() {},
    async getInput() {
      return {};
    },
    isPpeActive() {
      return true;
    },
    async pushItemWithCharge(item) {
      if (chargedCount >= maxChargeItems) {
        return { pushed: false, limitReached: true };
      }
      chargedCount += 1;
      dataset.push(item);
      return { pushed: true, limitReached: false };
    },
    async setValue(key, value) {
      kvStore.set(key, value);
      if (mode !== 'memory') {
        const kvDir = path.resolve(process.cwd(), 'storage', 'key_value_stores', 'default');
        await fs.mkdir(kvDir, { recursive: true });
        await fs.writeFile(path.join(kvDir, `${key}.json`), JSON.stringify(value, null, 2), 'utf8');
      }
    },
    async exit() {
      if (mode !== 'memory') {
        const dsDir = path.resolve(process.cwd(), 'storage', 'datasets');
        await fs.mkdir(dsDir, { recursive: true });
        await fs.writeFile(path.join(dsDir, 'default.json'), JSON.stringify(dataset, null, 2), 'utf8');
      }
    },
  };
}
