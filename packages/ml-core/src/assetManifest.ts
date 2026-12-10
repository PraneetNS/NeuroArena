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
  '/data/world_corpus_37works.txt': {
    path: '/data/world_corpus_37works.txt',
    bytes: 4493183,
    minBytes: 4000000,
    sha256: '8d856877dd1cbf26e05a256ed9bcc31c62f0e1389cc1f6274122f7f7b9db0a7b',
    contentType: 'text/plain',
    description: '37-work World Page Generator corpus (Canonical TRAIN minus 3 Sealed Test plays, 0% overlap with VAL and Sealed Test)'
  },
  '/assets/sealed_test_0f90b4e3.bin': {
    path: '/assets/sealed_test_0f90b4e3.bin',
    bytes: 360318,
    minBytes: 300000,
    sha256: '0f90b4e31bfaa71fbf167d3de75299d54fd63334b8ed0e850522cb3775c63c51',
    contentType: 'application/octet-stream',
    description: 'Sealed 3-play Verdict Test Set (bpe1024-v2 Uint16 tokens; loaded lazily ONLY at Verdict time)'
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
