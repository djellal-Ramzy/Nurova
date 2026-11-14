import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  await prisma.healthCheck.upsert({
    where: { id: 'seed-healthcheck' },
    update: {},
    create: {
      id: 'seed-healthcheck',
      status: 'ok',
    },
  });

  console.log('Database seed complete.');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error('Seeding failed:', error);
    await prisma.$disconnect();
    process.exit(1);
  });
