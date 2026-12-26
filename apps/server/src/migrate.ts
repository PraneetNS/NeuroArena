/** Applies the migrations and stops. The Node service does this by itself when it starts; Cloudflare cannot. */
import { connectPostgres, migrate } from './db.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');
const db = await connectPostgres(process.env.DATABASE_URL);
const applied = await migrate(db);
console.log(applied.length > 0 ? `Applied ${applied.join(', ')}` : 'Nothing to do.');
await db.close();
