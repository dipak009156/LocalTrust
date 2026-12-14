const prisma = require('./prisma');

const DEFAULT_SETTINGS = {
    commissionRate: '15',
    notifyDisputes: 'true',
    notifyVerifications: 'true',
    notifyLargeEscrow: 'false',
};

async function getPlatformSettings() {
    const rows = await prisma.platformSetting.findMany();
    const map = { ...DEFAULT_SETTINGS };
    for (const r of rows) {
        map[r.key] = r.value;
    }
    return {
        commissionRate: parseFloat(map.commissionRate) || 15,
        notifyDisputes: map.notifyDisputes === 'true',
        notifyVerifications: map.notifyVerifications === 'true',
        notifyLargeEscrow: map.notifyLargeEscrow === 'true',
    };
}

async function getCommissionRateDecimal() {
    const row = await prisma.platformSetting.findUnique({ where: { key: 'commissionRate' } });
    const pct = row ? parseFloat(row.value) : 15;
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return 0.15;
    return pct / 100;
}

module.exports = {
    DEFAULT_SETTINGS,
    getPlatformSettings,
    getCommissionRateDecimal,
};
