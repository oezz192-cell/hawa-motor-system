(function () {
  const SUPABASE_URL = 'https://uimijnlliorzjuhxylxx.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable__9_3ZL0maq9RQsp5Fb0saQ_4QCD4SwO';
  const TABLE = 'hawa_store';
  const QUEUE_KEY = 'hawa_sync_queue_v1';

  const TRACKED_KEYS = [
    'assemblyRecords',
    'prepRecords',
    'packagingRecords',
    'warehouseOrders',
    'warehouseModels',
    'warehouseStockBalance',
    'salesRecords',
    'hawa_sales_parties_v1',
    'localAluminumRecords',
    'hawa_work_orders_v1',
    'hawa_daily_targets_v1',
    'dailyTarget',
    'prepStatus',
    'hawa_engine_serials_v1',
    'hawa_hr_staff_v1',
    'hawa_hr_attendance_v1',
    'hawa_hr_deductions_v1',
    'hawa_hr_bonuses_v1',
    'hawa_hr_overtime_v1',
    'otc_specs',
    'otc_compare',
    'otc_reports',
    'otc_decisions',
    'otc_archive',
    'otc_knowledge',
    'otc_aftersales',
    'hawa_app_auth_v1'
  ];

  const headers = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates'
  };

  let isApplyingRemote = false;
  let isFlushingQueue = false;

  function isConfigured() {
    return Boolean(
      SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      !SUPABASE_ANON_KEY.startsWith('http') &&
      !SUPABASE_ANON_KEY.includes('PUT_YOUR_REAL')
    );
  }

  function safeParse(raw) {
    if (raw === null || raw === undefined) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }

  function serializeForDb(raw) {
    const parsed = safeParse(raw);
    return { __raw_type: typeof parsed === 'string' ? 'string' : 'json', value: parsed };
  }

  function deserializeFromDb(payload) {
    if (payload && typeof payload === 'object' && '__raw_type' in payload) {
      return payload.__raw_type === 'string' ? String(payload.value) : JSON.stringify(payload.value);
    }
    return typeof payload === 'string' ? payload : JSON.stringify(payload);
  }

  const origSetItem = localStorage.setItem.bind(localStorage);
  const origGetItem = localStorage.getItem.bind(localStorage);

  function enqueueKey(key, rawValue) {
    try {
      const queue = JSON.parse(origGetItem(QUEUE_KEY) || '{}');
      queue[key] = { rawValue, updatedAt: new Date().toISOString() };
      origSetItem(QUEUE_KEY, JSON.stringify(queue));
    } catch {}
  }

  function removeFromQueue(key) {
    try {
      const queue = JSON.parse(origGetItem(QUEUE_KEY) || '{}');
      delete queue[key];
      origSetItem(QUEUE_KEY, JSON.stringify(queue));
    } catch {}
  }

  async function pushKey(key, rawValue, updatedAt = new Date().toISOString()) {
    if (!isConfigured() || isApplyingRemote) return false;
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${TABLE}?on_conflict=storage_key`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          storage_key: key,
          payload: serializeForDb(rawValue),
          updated_at: updatedAt
        })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      removeFromQueue(key);
      return true;
    } catch (err) {
      enqueueKey(key, rawValue);
      console.warn('HawaSync push queued:', key, err);
      return false;
    }
  }

  async function flushQueue() {
    if (!isConfigured() || isFlushingQueue) return;
    isFlushingQueue = true;
    try {
      const queue = JSON.parse(origGetItem(QUEUE_KEY) || '{}');
      for (const [key, entry] of Object.entries(queue)) {
        await pushKey(key, entry.rawValue, entry.updatedAt);
      }
    } finally {
      isFlushingQueue = false;
    }
  }

  async function pullAll() {
    if (!isConfigured()) return;
    await flushQueue();
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${TABLE}?select=storage_key,payload`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`
        }
      });
      if (!res.ok) return;
      const rows = await res.json();
      if (!Array.isArray(rows) || !rows.length) return;

      isApplyingRemote = true;
      let changed = false;
      rows.forEach((row) => {
        if (!TRACKED_KEYS.includes(row.storage_key)) return;
        const remoteStr = deserializeFromDb(row.payload);
        const localStr = origGetItem(row.storage_key);
        if (remoteStr !== localStr) {
          origSetItem(row.storage_key, remoteStr);
          changed = true;
        }
      });
      isApplyingRemote = false;

      if (changed) {
        window.dispatchEvent(new CustomEvent('hawa:synced'));
      }
    } catch (err) {
      isApplyingRemote = false;
      console.warn('HawaSync pull failed:', err);
    }
  }

  localStorage.setItem = function (key, value) {
    origSetItem(key, value);
    if (TRACKED_KEYS.includes(key) && !isApplyingRemote) {
      pushKey(key, value);
    }
  };

  window.HawaSync = { pullAll, pushKey, flushQueue, TRACKED_KEYS, isConfigured };

  window.addEventListener('DOMContentLoaded', () => {
    pullAll();
    setInterval(pullAll, 10000);
  });
  window.addEventListener('online', flushQueue);
})();