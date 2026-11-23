import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

config({ path: ['.env.local', '.env'], quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Generation/validation need no live database; database commands require DATABASE_URL.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
