/**
 * Build-time Asset Integrity Manifest.
 * 
 * Contains SHA-256 digests, size bounds, and expected MIME types for all
 * critical training datasets, tokenizers, and model checkpoint weights.
 */

export interface AssetManifestEntry {
  path: string;
  bytes: number;
  minBytes: number;
  sha256: string;
  contentType: string;
  description: string;
}

export const ASSET_MANIFEST: Record<string, AssetManifestEntry> = {
  '/shakespeare.txt': {
    path: '/shakespeare.txt',
    bytes: 5422619,
    minBytes: 5000000,
    sha256: '0a7fc75eba9b3a188da3d5dc6f2f50847453d4725504be78c5bc1cb6a57d4132',
    contentType: 'text/plain',
    description: 'Complete Works of William Shakespeare (Project Gutenberg #100 stripped corpus)'
  },
  '/assets/elder_preset_s.bin': {
    path: '/assets/elder_preset_s.bin',
    bytes: 1882436,
    minBytes: 1500000,
    sha256: '2546232ade43d0efa1d5768945ff981af4aa16bfe231c119ba67002f04137363',
    contentType: 'application/octet-stream',
    description: 'The Elder 12,000-step canonical 40-work TRAIN checkpoint (splitId shakespeare-4play-v2, bpe1024-v2 FP16)'
  },
  '/assets/elder_austen_tuned.bin': {
    path: '/assets/elder_austen_tuned.bin',
    bytes: 1882416,
    minBytes: 1500000,
    sha256: 'b473198a205dd85e3e1d00ea1545a8a90d0afb00886b5332c0f119924926e885',
    contentType: 'application/octet-stream',
    description: 'The Elder Austen-adapted checkpoint (steps=100, replay=25%, derived from canonical Elder-H, bpe1024-v2 FP16)'
  },
  '/data/train_corpus_canonical.txt': {
    path: '/data/train_corpus_canonical.txt',
    bytes: 4919858,
    minBytes: 4500000,
    sha256: 'b046b955b5349615e48d6e219d5d7b019d8d0d9ec42e699654aca4a690276aec',
    contentType: 'text/plain',
    description: 'Canonical 40-work Shakespeare TRAIN text (splitId shakespeare-4play-v2, 0% overlap with General VAL)'
  },
  '/data/bpe_1024.json': {
    path: '/data/bpe_1024.json',
    bytes: 34361,
    minBytes: 25000,
    sha256: '5f63788d1f7b412b9a224be47e62643e3aeec17f53d6cd4f930470046b08007d',
    contentType: 'application/json',
    description: 'Pretrained ByteBPE-1024 Vocabulary and Merge Tables (bpe1024-v2)'
  }
};
