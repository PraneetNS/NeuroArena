/** Applies the migrations and stops. The Node service does this by itself when it starts; Cloudflare cannot. */
import { connectPostgres, migrate } from './db.js';

const databaseUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Set DATABASE_URL_UNPOOLED or DATABASE_URL.');
const db = await connectPostgres(databaseUrl);
try {
  const applied = await migrate(db);
  console.log(applied.length > 0 ? `Applied ${applied.join(', ')}` : 'Nothing to do.');
} finally {
  await db.close();
}
