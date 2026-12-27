// تاريخ محلي بصيغة YYYY-MM-DD لتجنب فروق توقيت UTC
function getLocalISODate(date = new Date()) {
    const offsetMs = date.getTimezoneOffset() * 60 * 1000;
    return new Date(date.getTime() - offsetMs).toISOString().split('T')[0];
}

// تحديث التاريخ والوقت تلقائياً كل ثانية
function updateClock() {
    const now = new Date();
    const dateOptions = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    const dateEl = document.getElementById('live-date');
    const timeEl = document.getElementById('live-time');

    if (dateEl) dateEl.textContent = now.toLocaleDateString('ar-EG', dateOptions);
    if (timeEl) timeEl.textContent = now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

setInterval(updateClock, 1000);
updateClock();

function safeReadJSON(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
}

function getPrepLateText() {
    const STAGES = [
        'البستم', 'غطاء التكهات', 'رأس السلندر', 'السلندر',
        'وش الزيت', 'وش الكهرباء', 'ليزر الحفر',
        'مكبس الكارتيرة اليمين', 'مكبس الكارتيرة الشمال'
    ];
    const ALIASES = {
        'كارتيرة يمين': 'مكبس الكارتيرة اليمين',
        'كارتيرة شمال': 'مكبس الكارتيرة الشمال',
        'وش ديزير': 'ليزر الحفر'
    };
    const REVERSE_ALIASES = {
        'مكبس الكارتيرة اليمين': 'كارتيرة يمين',
        'مكبس الكارتيرة الشمال': 'كارتيرة شمال',
        'ليزر الحفر': 'وش ديزير'
    };

    try {
        const records = safeReadJSON('prepRecords', []);
        const targets = safeReadJSON('hawa_daily_targets_v1', {});
        const fallback = Number(localStorage.getItem('dailyTarget')) || 500;
        const todayISO = getLocalISODate();
        const todayRecords = Array.isArray(records) ? records.filter(r => r && r.date === todayISO) : [];

        if (!todayRecords.length) {
            return localStorage.getItem('prepStatus') || 'لا توجد بيانات مسجلة';
        }

        const prepMap = targets?.prep || {};
        const late = STAGES.filter(st => {
            const qty = todayRecords
                .filter(r => (ALIASES[r.stage] || r.stage) === st)
                .reduce((s, r) => s + (Number(r.qty) || 0), 0);
            const rawGoal = prepMap[st] ?? prepMap[REVERSE_ALIASES[st]];
            const goal = Number(rawGoal) > 0 ? Number(rawGoal) : fallback;
            return qty < goal;
        });

        if (!late.length) return 'مكتمل';
        return `متأخر: ${late.join('، ')}`;
    } catch {
        return localStorage.getItem('prepStatus') || 'لا توجد بيانات مسجلة';
    }
}

function sumTodayByKeys(keys, todayISO) {
    for (const key of keys) {
        const list = safeReadJSON(key, null);
        if (Array.isArray(list) && list.length) {
            return list
                .filter(r => r && String(r.date || r.createdAt || '').startsWith(todayISO))
                .reduce((sum, r) => sum + (Number(r.produced ?? r.production ?? r.qty ?? r.quantity ?? 0) || 0), 0);
        }
    }
    return null;
}

// قراءة الإحصائيات من localStorage وتحديث لوحة التحكم تلقائياً
function loadDashboardStats() {
    try {
        const todayISO = getLocalISODate();
        const readList = (k) => {
            const data = safeReadJSON(k, []);
            return Array.isArray(data) ? data : [];
        };

        const unifiedTargets = safeReadJSON('hawa_daily_targets_v1', null);
        const baseTarget = Number(localStorage.getItem('dailyTarget')) || 500;
        const target = unifiedTargets?.assembly ? Number(unifiedTargets.assembly) : baseTarget;
        const packTarget = unifiedTargets?.packaging ? Number(unifiedTargets.packaging) : target;

        // 1. التجميع اليومي
        const asmSum = sumTodayByKeys(['assemblyRecords', 'hawa_assembly_v1'], todayISO);
        const assemblyCount = asmSum !== null ? asmSum : (Number(localStorage.getItem('assemblyToday')) || 0);

        // 2. التغليف اليومي
        const pkgSum = sumTodayByKeys(['packagingRecords', 'hawa_packaging_v1'], todayISO);
        const packCount = pkgSum !== null ? pkgSum : (Number(localStorage.getItem('packagingToday')) || 0);

        // 3. المواتير (اليوم والإجمالي)
        const serialsPrimary = readList('hawa_engine_serials_v1');
        const serialsList = serialsPrimary.length ? serialsPrimary : readList('motorSerials');
        const serialsToday = serialsList.length
            ? serialsList.filter(r => r && String(r.date || r.createdAt || '').startsWith(todayISO)).length
            : (Number(localStorage.getItem('serialsToday')) || 0);
        const serialsTotal = serialsList.length
            ? serialsList.length
            : (Number(localStorage.getItem('serialsTotal')) || 0);

        // 4. المبيعات اليومية (مع دعم السجلات إن وجدت)
        const salesSum = sumTodayByKeys(['salesRecords', 'hawa_sales_v1'], todayISO);
        const salesToday = salesSum !== null ? salesSum : (Number(localStorage.getItem('salesToday')) || 0);

        // 5. باقي المؤشرات
        const hrPresent = Number(localStorage.getItem('hrPresent')) || 0;
        const hrTotal = Number(localStorage.getItem('hrTotal')) || 0;
        const techReports = Number(localStorage.getItem('techReports')) || 0;
        const techFaults = Number(localStorage.getItem('techFaults')) || 0;
        const aftersalesList = readList('otc_aftersales');

        // 6. المخازن، الألومنيوم المحلي، وأوامر الشغل (ربط مرن حسب المفاتيح المتاحة)
        const warehouseList = readList('warehouseItems').length ? readList('warehouseItems') : readList('hawa_warehouse_v1');
        const aluminumList = readList('aluminumItems').length ? readList('aluminumItems') : readList('hawa_aluminum_v1');
        const workOrdersList = readList('workOrders').length ? readList('workOrders') : readList('hawa_work_orders_v1');
        const pendingOrders = workOrdersList.filter(o => o && o.status !== 'completed' && o.status !== 'مكتمل').length;

        // حساب النسب المئوية بأمان
        const assemblyPct = target > 0 ? ((assemblyCount / target) * 100).toFixed(1) : '0.0';
        const packPct = packTarget > 0 ? ((packCount / packTarget) * 100).toFixed(1) : '0.0';
        const hrPct = hrTotal > 0 ? ((hrPresent / hrTotal) * 100).toFixed(1) : '0.0';

        // تحديث العناصر
        const setText = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val;
        };

        setText('sum-assembly', `${assemblyCount} / ${target} (${assemblyPct}%)`);
        setText('sum-packaging', `${packCount} / ${packTarget} (${packPct}%)`);
        setText('sum-serials', `${serialsToday} موتور`);
        setText('sum-sales', `${salesToday} قطعة`);
        setText('sum-hr', `${hrPct}% (${hrPresent}/${hrTotal})`);

        setText('card-assembly-count', `إنتاج اليوم: ${assemblyCount} / ${target}`);
        setText('card-assembly-pct', `نسبة الإنجاز: ${assemblyPct}%`);
        setText('card-prep-status', getPrepLateText());
        setText('card-pack-count', `إنتاج اليوم: ${packCount} / ${packTarget}`);
        setText('card-pack-pct', `نسبة الإنجاز: ${packPct}%`);
        setText('card-warehouse-status', warehouseList.length ? `أصناف مسجلة: ${warehouseList.length}` : 'إدارة المخازن (يدوي)');
        setText('card-sales-count', `مبيعات اليوم: ${salesToday} قطعة`);
        setText('card-aluminum-status', aluminumList.length ? `خامات مسجلة: ${aluminumList.length}` : 'مخزون القطع المحلية');
        setText('card-hr-status', `نسبة الحضور: ${hrPct}% (${hrPresent}/${hrTotal})`);
        setText('card-tech-status', `تقارير: ${techReports} | أعطال: ${techFaults}`);
        setText('card-target-val', `هدف اليوم: ${target}`);
        setText('card-target-pct', `إنجاز التجميع: ${assemblyPct}%`);
        setText('card-aftersales-count', `إجمالي الأعطال: ${aftersalesList.length}`);
        setText('card-serials-status', `اليوم: ${serialsToday} موتور | الإجمالي: ${serialsTotal}`);
        setText('card-orders-status', pendingOrders ? `أوامر شغل مستحقة: ${pendingOrders}` : 'لا توجد أوامر شغل مستحقة');

        const statusEl = document.getElementById('system-status');
        if (statusEl) {
            statusEl.textContent = navigator.onLine ? '● النظام متصل' : '● وضع محلي (بدون إنترنت)';
        }
    } catch (err) {
        console.error('loadDashboardStats error:', err);
    }
}

loadDashboardStats();
window.addEventListener('pageshow', loadDashboardStats);
window.addEventListener('storage', loadDashboardStats);
window.addEventListener('online', loadDashboardStats);
window.addEventListener('offline', loadDashboardStats);

(function initAppAuth() {
    const auth = safeReadJSON('hawa_app_auth_v1', null);
    const gate = document.getElementById('auth-gate');
    const form = document.getElementById('auth-form');
    if (!auth || !auth.enabled || !auth.password || !gate || !form) return;
    if (sessionStorage.getItem('hawa_unlocked') === '1') return;

    gate.hidden = false;
    gate.style.display = 'flex';

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const u = document.getElementById('auth-user').value.trim();
        const p = document.getElementById('auth-pass').value;
        const okUser = !auth.username || u === auth.username;
        if (okUser && p === auth.password) {
            sessionStorage.setItem('hawa_unlocked', '1');
            gate.style.display = 'none';
            gate.hidden = true;
        } else {
            document.getElementById('auth-error').textContent = 'اسم المستخدم أو كلمة المرور غير صحيحة';
        }
    });
})();