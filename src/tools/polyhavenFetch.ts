import {
  downloadPolyHavenAsset,
  searchPolyHaven,
  type PolyHavenAssetType,
} from '../lib/polyhavenClient.js';
import { assertWithinWorkspace } from '../lib/security.js';

export interface PolyHavenFetchInput {
  action: 'search' | 'download';
  type: PolyHavenAssetType;
  query?: string;
  assetId?: string;
  resolution?: '1k' | '2k';
  destDir?: string;
  limit?: number;
  workspaceRoot?: string;
}

export async function polyhavenFetchAsset(input: PolyHavenFetchInput) {
  if (input.action === 'search') {
    const query = (input.query ?? '').trim();
    const results = await searchPolyHaven(input.type, query, input.limit ?? 8);
    return {
      action: 'search',
      type: input.type,
      query,
      count: results.length,
      results,
      tip: 'Call polyhaven_fetch_asset with action="download" and a chosen assetId to save locally (zero CORS issues, nor_gl + ARM guaranteed).',
    };
  }

  if (!input.assetId || !input.assetId.trim()) {
    throw new Error('Parameter "assetId" is required when action="download".');
  }

  const destDirAbs = assertWithinWorkspace(input.destDir || 'public/assets', input.workspaceRoot);
  const downloaded = await downloadPolyHavenAsset({
    type: input.type,
    assetId: input.assetId.trim(),
    resolution: input.resolution ?? '1k',
    destDir: destDirAbs,
  });

  return {
    action: 'download',
    destDir: destDirAbs,
    ...downloaded,
  };
}
