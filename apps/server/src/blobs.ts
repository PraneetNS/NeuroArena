/** Where adapter files live: object storage when it is configured, the database otherwise. */
import type { Db } from './postgres.js';

export interface Blobs {
  /** False when the bytes belong in the database row itself. */
  external: boolean;
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>;
}

export const inDatabase: Blobs = { external: false, put: async () => {}, get: async () => null, remove: async () => {} };

export interface S3Settings { endpoint: string; bucket: string; keyId: string; secret: string; region?: string }

/** AWS S3, Cloudflare R2 (region `auto`) or anything that speaks the same protocol. */
export async function s3Blobs({ endpoint, bucket, keyId, secret, region = 'auto' }: S3Settings): Promise<Blobs> {
  const { AwsClient } = await import('aws4fetch');
  const client = new AwsClient({ accessKeyId: keyId, secretAccessKey: secret, service: 's3', region });
  const call = async (method: string, key: string, body?: Uint8Array): Promise<Response> => {
    const res = await client.fetch(`${endpoint.replace(/\/+$/, '')}/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`, { method, body: body as BodyInit | undefined });
    if (!res.ok && res.status !== 404) throw new Error(`Object storage answered ${res.status} to ${method}.`);
    return res;
  };
  return {
    external: true,
    put: async (key, data) => { if ((await call('PUT', key, data)).status === 404) throw new Error('The storage bucket does not exist.'); },
    get: async (key) => { const res = await call('GET', key); return res.status === 404 ? null : new Uint8Array(await res.arrayBuffer()); },
    remove: async (key) => { await call('DELETE', key); }
  };
}

export const blobKey = (player: string, kind: string, id: string): string => `players/${player}/${kind}/${id}`;

/** Removes a player's files. Their rows go with the account, so this has to run first. */
export async function removeAllBlobs(db: Db, blobs: Blobs, player: string): Promise<void> {
  if (!blobs.external) return;
  for (const { kind, id } of await db.query('select kind, id from weights where player_id = $1', [player])) await blobs.remove(blobKey(player, kind, id));
}
