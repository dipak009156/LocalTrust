/**
 * prisma/seed.js
 * Run: npx prisma db seed
 *
 * Seeds:
 *  - Existing operations admin plus fixed demo customer, worker, and admin accounts
 *  - Service categories (parent + leaf) so the home screen has real data
 *  - ReviewTags
 *  - Representative demo bookings and one dispute for local exploration
 */

require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

function assertSafeSeedTarget() {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('Demo seeding is disabled when NODE_ENV=production.');
    }
    if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL is required before seeding.');
    }
    const hostname = new URL(process.env.DATABASE_URL).hostname;
    const localHosts = new Set(['localhost', '127.0.0.1', '::1', 'postgres']);
    if (!localHosts.has(hostname) && process.env.ALLOW_REMOTE_DEMO_SEED !== 'true') {
        throw new Error('Refusing to seed a remote database. Use a local development database or explicitly review ALLOW_REMOTE_DEMO_SEED.');
    }
}

async function main() {
    assertSafeSeedTarget();
    console.log('🌱 Seeding database...');

    // ─── Admin ────────────────────────────────────────────────────────────────
    const admin = await prisma.admin.upsert({
        where:  { phone: '9000000003' },
        update: { name: 'Demo Admin' },
        create: {
            phone: '9000000003',
            name:  'Demo Admin',
        },
    });
    console.log(`✅ Admin: ${admin.name} (${admin.phone})`);

    // ─── Service Categories ───────────────────────────────────────────────────
    // Parent categories first
    const parents = await Promise.all([
        prisma.serviceCategory.upsert({
            where:  { id: 'cat-plumbing' },
            update: {},
            create: { id: 'cat-plumbing',   name: 'Plumbing',    iconUrl: '🚰', isActive: true },
        }),
        prisma.serviceCategory.upsert({
            where:  { id: 'cat-electrical' },
            update: {},
            create: { id: 'cat-electrical', name: 'Electrical',  iconUrl: '⚡', isActive: true },
        }),
        prisma.serviceCategory.upsert({
            where:  { id: 'cat-cleaning' },
            update: {},
            create: { id: 'cat-cleaning',   name: 'Cleaning',    iconUrl: '🧹', isActive: true },
        }),
        prisma.serviceCategory.upsert({
            where:  { id: 'cat-ac' },
            update: {},
            create: { id: 'cat-ac',         name: 'AC Repair',   iconUrl: '❄️', isActive: true },
        }),
        prisma.serviceCategory.upsert({
            where:  { id: 'cat-carpentry' },
            update: {},
            create: { id: 'cat-carpentry',  name: 'Carpentry',   iconUrl: '🪚', isActive: true },
        }),
        prisma.serviceCategory.upsert({
            where:  { id: 'cat-painting' },
            update: {},
            create: { id: 'cat-painting',   name: 'Painting',    iconUrl: '🎨', isActive: true },
        }),
    ]);
    console.log(`✅ ${parents.length} parent categories seeded`);

    // Leaf categories (sub-services with fixed prices)
    const leaves = [
        // Plumbing
        { id: 'cat-tap-repair',      parentId: 'cat-plumbing',   name: 'Tap Repair',        fixedPrice: 249 },
        { id: 'cat-pipe-leak',       parentId: 'cat-plumbing',   name: 'Pipe Leak Fix',      fixedPrice: 349 },
        { id: 'cat-drain-clean',     parentId: 'cat-plumbing',   name: 'Drain Cleaning',     fixedPrice: 399 },
        { id: 'cat-toilet-repair',   parentId: 'cat-plumbing',   name: 'Toilet Repair',      fixedPrice: 299 },
        // Electrical
        { id: 'cat-fan-repair',      parentId: 'cat-electrical', name: 'Fan Repair',         fixedPrice: 199 },
        { id: 'cat-switch-repair',   parentId: 'cat-electrical', name: 'Switch/Socket Fix',  fixedPrice: 149 },
        { id: 'cat-wiring',          parentId: 'cat-electrical', name: 'New Wiring',         fixedPrice: 599 },
        // Cleaning
        { id: 'cat-home-clean',      parentId: 'cat-cleaning',   name: 'Full Home Cleaning', fixedPrice: 1299 },
        { id: 'cat-sofa-clean',      parentId: 'cat-cleaning',   name: 'Sofa Cleaning',      fixedPrice: 799 },
        { id: 'cat-bathroom-clean',  parentId: 'cat-cleaning',   name: 'Bathroom Cleaning',  fixedPrice: 499 },
        // AC
        { id: 'cat-ac-service',      parentId: 'cat-ac',         name: 'AC Service',         fixedPrice: 599 },
        { id: 'cat-ac-gas',          parentId: 'cat-ac',         name: 'AC Gas Refill',      fixedPrice: 1499 },
        { id: 'cat-ac-install',      parentId: 'cat-ac',         name: 'AC Installation',    fixedPrice: 1799 },
        // Carpentry
        { id: 'cat-furniture-fix',   parentId: 'cat-carpentry',  name: 'Furniture Repair',   fixedPrice: 399 },
        { id: 'cat-door-repair',     parentId: 'cat-carpentry',  name: 'Door/Window Fix',    fixedPrice: 299 },
        // Painting
        { id: 'cat-room-paint',      parentId: 'cat-painting',   name: 'Room Painting',      fixedPrice: 2999 },
        { id: 'cat-touch-paint',     parentId: 'cat-painting',   name: 'Touch-up Paint',     fixedPrice: 799 },
    ];

    for (const leaf of leaves) {
        await prisma.serviceCategory.upsert({
            where:  { id: leaf.id },
            update: {},
            create: { ...leaf, isActive: true },
        });
    }
    console.log(`✅ ${leaves.length} service sub-categories seeded`);

    // ─── Review Tags ──────────────────────────────────────────────────────────
    const tags = [
        { label: 'On Time',       slug: 'on_time',        type: 'positive' },
        { label: 'Clean Work',    slug: 'clean_work',     type: 'positive' },
        { label: 'Professional',  slug: 'professional',   type: 'positive' },
        { label: 'Polite',        slug: 'polite',         type: 'positive' },
        { label: 'Good Value',    slug: 'good_value',     type: 'positive' },
        { label: 'Fixed First Try', slug: 'fixed_first_try', type: 'positive' },
        { label: 'Late Arrival',  slug: 'late_arrival',   type: 'negative' },
        { label: 'Overcharged',   slug: 'overcharged',    type: 'negative' },
        { label: 'Rude Behaviour',slug: 'rude',           type: 'negative' },
        { label: 'Incomplete Job',slug: 'incomplete',     type: 'negative' },
    ];

    for (const tag of tags) {
        await prisma.reviewTag.upsert({
            where:  { slug: tag.slug },
            update: {},
            create: tag,
        });
    }
    console.log(`✅ ${tags.length} review tags seeded`);

    // ─── Fixed demo identities ────────────────────────────────────────────────
    const demoCustomer = await prisma.user.upsert({
        where: { phone: '9000000001' },
        update: { name: 'Demo Customer', city: 'Mumbai' },
        create: { phone: '9000000001', name: 'Demo Customer', city: 'Mumbai' },
    });
    const demoWorker = await prisma.worker.upsert({
        where: { phone: '9000000002' },
        update: {
            name: 'Demo Worker', city: 'Mumbai', status: 'verified',
            aadhaarVerified: true, policeVerified: true, isAvailable: true,
            homeLat: 19.076, homeLng: 72.8777, avgRating: 4.8, totalJobs: 8,
        },
        create: {
            phone: '9000000002', name: 'Demo Worker', city: 'Mumbai', status: 'verified',
            aadhaarVerified: true, policeVerified: true, isAvailable: true,
            homeLat: 19.076, homeLng: 72.8777, avgRating: 4.8, totalJobs: 8,
        },
    });
    const tapCategory = await prisma.serviceCategory.findUnique({ where: { id: 'cat-tap-repair' } });
    if (!tapCategory) throw new Error('Demo service category cat-tap-repair was not seeded.');

    await prisma.workerSkill.upsert({
        where: { workerId_categoryId: { workerId: demoWorker.id, categoryId: tapCategory.id } },
        update: { badge: 'skill_tested', testScore: 95 },
        create: { workerId: demoWorker.id, categoryId: tapCategory.id, badge: 'skill_tested', testScore: 95 },
    });

    const demoBookings = [
        { id: 'demo-booking-pending', status: 'pending', workerId: null, problemDesc: 'Kitchen tap is leaking.' },
        { id: 'demo-booking-accepted', status: 'accepted', workerId: demoWorker.id, problemDesc: 'Bathroom tap needs a replacement.' },
        { id: 'demo-booking-completed', status: 'completed', workerId: demoWorker.id, problemDesc: 'Demo completed repair.' },
        { id: 'demo-booking-disputed', status: 'disputed', workerId: demoWorker.id, problemDesc: 'Demo dispute workflow.' },
    ];
    for (const item of demoBookings) {
        await prisma.booking.upsert({
            where: { id: item.id },
            update: {
                userId: demoCustomer.id, workerId: item.workerId, categoryId: tapCategory.id,
                status: item.status, problemDesc: item.problemDesc,
            },
            create: {
                id: item.id, userId: demoCustomer.id, workerId: item.workerId,
                categoryId: tapCategory.id, status: item.status,
                address: 'Demo address, Mumbai', lat: 19.076, lng: 72.8777,
                problemDesc: item.problemDesc, basePrice: tapCategory.fixedPrice ?? 249,
                otpCode: item.status === 'accepted' ? '2468' : null,
                otpVerified: false,
            },
        });
    }
    const disputedBooking = await prisma.booking.findUnique({ where: { id: 'demo-booking-disputed' } });
    await prisma.dispute.upsert({
        where: { bookingId: disputedBooking.id },
        update: { reason: 'Demo dispute for admin review.', outcome: 'pending' },
        create: { bookingId: disputedBooking.id, reason: 'Demo dispute for admin review.', outcome: 'pending' },
    });
    console.log(`✅ Demo accounts: customer ${demoCustomer.phone}, worker ${demoWorker.phone}, admin ${admin.phone}`);
    console.log(`✅ ${demoBookings.length} demo bookings and one pending dispute seeded`);

    console.log('\n🎉 Seed complete!');
    console.log('──────────────────────────────');
    console.log('Local demo OTP is 123456 when DEMO_AUTH_ENABLED=true (non-production only).');
    console.log('──────────────────────────────');
}

main()
    .catch(e => { console.error(e); process.exit(1); })
    .finally(() => prisma.$disconnect());
