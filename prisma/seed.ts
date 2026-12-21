// Development seed: a varied worksheet catalog for local testing.
// Run with `npx prisma db seed` (Node 22). Idempotent: every row is upserted by
// a fixed slug or email, so running it again updates the rows instead of
// adding duplicates. It never deletes anything.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Role } from '@prisma/client';
import * as dotenv from 'dotenv';

dotenv.config({ quiet: true });

const BUCKET_NAME =
  process.env.AWS_S3_BUCKET_NAME ||
  'worksheet-bucket-133775959966-eu-north-1-an';
const REGION = process.env.AWS_REGION || 'eu-north-1';

// Files that already exist in the bucket: a public cover image for the catalog
// and a private file for downloads after purchase.
const COVER_URL = `https://${BUCKET_NAME}.s3.${REGION}.amazonaws.com/previews/cover-bg.jpeg`;
const DOWNLOAD_KEY = 'products/bg.jpeg';

// Author of every seeded worksheet. No password, so nobody can log in as it.
const SEED_AUTHOR = {
  email: 'seed-teacher@example.com',
  fullName: 'Sample Teacher',
};

interface SeedWorksheet {
  slug: string;
  title: string;
  description: string;
  price: number;
  gradeLevel: string;
  subject: string;
}

const WORKSHEETS: SeedWorksheet[] = [
  {
    slug: 'seed-math-counting-to-20',
    title: 'Counting to 20 with Animals',
    description: 'Count, trace and colour the animals in each group.',
    price: 0,
    gradeLevel: 'Kindergarten',
    subject: 'Math',
  },
  {
    slug: 'seed-math-addition-within-10',
    title: 'Addition Within 10',
    description: 'Picture-supported addition practice with number lines.',
    price: 3.5,
    gradeLevel: 'Grade 1',
    subject: 'Math',
  },
  {
    slug: 'seed-math-multiplication-tables',
    title: 'Multiplication Tables 2–10',
    description: 'Timed drills and a times-table puzzle for fluency.',
    price: 5,
    gradeLevel: 'Grade 3',
    subject: 'Math',
  },
  {
    slug: 'seed-math-fractions-grade-5',
    title: 'Adding and Subtracting Fractions',
    description: 'Unlike denominators, mixed numbers and word problems.',
    price: 9.99,
    gradeLevel: 'Grade 5',
    subject: 'Math',
  },
  {
    slug: 'seed-math-linear-equations',
    title: 'Solving Linear Equations',
    description: 'One- and two-step equations with an answer key.',
    price: 12.5,
    gradeLevel: 'Grade 8',
    subject: 'Math',
  },
  {
    slug: 'seed-english-phonics-short-vowels',
    title: 'Phonics: Short Vowel Sounds',
    description: 'Match pictures to short a, e, i, o and u words.',
    price: 2.99,
    gradeLevel: 'Kindergarten',
    subject: 'English',
  },
  {
    slug: 'seed-english-reading-comprehension',
    title: 'Reading Comprehension: Short Stories',
    description: 'Three short stories with questions on main idea and detail.',
    price: 6.5,
    gradeLevel: 'Grade 4',
    subject: 'English',
  },
  {
    slug: 'seed-english-persuasive-writing',
    title: 'Persuasive Writing Planner',
    description: 'Graphic organisers for claims, reasons and evidence.',
    price: 7.99,
    gradeLevel: 'Grade 6',
    subject: 'English',
  },
  {
    slug: 'seed-science-plant-life-cycle',
    title: 'The Life Cycle of a Plant',
    description: 'Label, cut and sequence the stages of plant growth.',
    price: 4.5,
    gradeLevel: 'Grade 2',
    subject: 'Science',
  },
  {
    slug: 'seed-science-states-of-matter',
    title: 'States of Matter Lab Sheet',
    description: 'Observe and record solids, liquids and gases at home.',
    price: 8,
    gradeLevel: 'Grade 5',
    subject: 'Science',
  },
  {
    slug: 'seed-science-cells',
    title: 'Plant and Animal Cells',
    description: 'Compare organelles with a labelling activity and quiz.',
    price: 10,
    gradeLevel: 'Grade 7',
    subject: 'Science',
  },
  {
    slug: 'seed-history-ancient-egypt',
    title: 'Ancient Egypt Timeline',
    description: 'Build a timeline from the pyramids to Cleopatra.',
    price: 6,
    gradeLevel: 'Grade 6',
    subject: 'History',
  },
  {
    slug: 'seed-geography-continents-oceans',
    title: 'Continents and Oceans Map',
    description: 'Label the world map and match facts to each continent.',
    price: 3.99,
    gradeLevel: 'Grade 3',
    subject: 'Geography',
  },
  {
    slug: 'seed-art-colour-wheel',
    title: 'Colour Wheel and Colour Mixing',
    description: 'Primary, secondary and tertiary colours in a painting task.',
    price: 0,
    gradeLevel: 'Grade 2',
    subject: 'Art',
  },
];

function databaseHost(url: string | undefined) {
  if (!url) {
    throw new Error('DATABASE_URL is not set.');
  }
  return new URL(url).hostname;
}

async function seed(prisma: PrismaClient) {
  const author = await prisma.user.upsert({
    where: { email: SEED_AUTHOR.email },
    update: { fullName: SEED_AUTHOR.fullName, role: Role.TEACHER },
    create: { ...SEED_AUTHOR, role: Role.TEACHER },
  });

  for (const worksheet of WORKSHEETS) {
    const data = {
      ...worksheet,
      fileUrl: COVER_URL,
      s3Key: DOWNLOAD_KEY,
      authorId: author.id,
    };
    await prisma.worksheet.upsert({
      where: { slug: worksheet.slug },
      update: data,
      create: data,
    });
  }

  console.log(
    `Seeded ${WORKSHEETS.length} worksheets by ${SEED_AUTHOR.email}.`,
  );
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed: NODE_ENV is production.');
  }

  const connectionString = process.env.DATABASE_URL;
  console.log(`Seeding database at ${databaseHost(connectionString)}`);

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
  try {
    await seed(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Seed failed:', error);
  process.exitCode = 1;
});
