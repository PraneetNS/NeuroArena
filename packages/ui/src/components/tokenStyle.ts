import type { CSSProperties } from 'react';
import { tokenColor } from '@na/ml-core';

/** The colours of a token's chip: the same id looks the same in every panel and in the world. */
export const tokenStyle = (id: number): CSSProperties => ({ background: tokenColor(id, 60, 0.17), borderColor: tokenColor(id, 66, 0.55) });
