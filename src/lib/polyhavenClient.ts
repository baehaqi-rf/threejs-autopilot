import fs from 'node:fs';
import path from 'node:path';
import { CACHE_ROOT } from './versions.js';

export type PolyHavenAssetType = 'hdris' | 'textures' | 'models';

const API_BASE = 'https://api.polyhaven.com';
const USER_AGENT = 'ThreeJS-Autopilot-MCP/3.0 (+https://github.com/baehaqi-rf/threejs-autopilot)';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours (respects Poly Haven cache policy)

export interface PolyHavenSearchItem {
  id: string;
  name: string;
  type: PolyHavenAssetType;
  categories: string[];
  tags: string[];
  downloadCount: number;
  thumbnailUrl: string;
}

export interface DownloadedFileRecord {
  role: string;
  localPath: string;
  relativePath: string;
  url: string;
  bytes: number;
}

function getCacheDir(): string {
  const dir = path.join(CACHE_ROOT, 'polyhaven');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function fetchJsonCached<T>(cacheKey: string, url: string): Promise<T> {
  const cacheFile = path.join(getCacheDir(), `${cacheKey.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
  try {
    if (fs.existsSync(cacheFile)) {
      const stat = fs.statSync(cacheFile);
      if (Date.now() - stat.mtimeMs < CACHE_TTL_MS) {
        return JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as T;
      }
    }
  } catch {
    // Cache read error -> refetch cleanly
  }

  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    throw new Error(`Poly Haven API error (${res.status} ${res.statusText}) for ${url}`);
  }
  const data = (await res.json()) as T;
  try {
    fs.writeFileSync(cacheFile, JSON.stringify(data), 'utf8');
  } catch {
    // Non-fatal cache write error
  }
  return data;
}

async function downloadFile(url: string, destPath: string): Promise<number> {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    throw new Error(`Failed downloading Poly Haven file (${res.status}): ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
  return buf.byteLength;
}

export async function searchPolyHaven(
  type: PolyHavenAssetType,
  query: string,
  limit = 8
): Promise<PolyHavenSearchItem[]> {
  const catalog = await fetchJsonCached<Record<string, any>>(
    `assets_${type}`,
    `${API_BASE}/assets?t=${type}`
  );
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const scored: Array<{ score: number; item: PolyHavenSearchItem }> = [];

  for (const [id, meta] of Object.entries(catalog)) {
    const name = String(meta?.name ?? id);
    const categories: string[] = Array.isArray(meta?.categories) ? meta.categories : [];
    const tags: string[] = Array.isArray(meta?.tags) ? meta.tags : [];
    const haystack = `${id} ${name} ${categories.join(' ')} ${tags.join(' ')}`.toLowerCase();

    let score = 0;
    if (tokens.length === 0) {
      score = 1;
    } else {
      for (const tok of tokens) {
        if (id.toLowerCase().includes(tok)) score += 4;
        if (name.toLowerCase().includes(tok)) score += 3;
        if (tags.some((t) => t.toLowerCase().includes(tok))) score += 2;
        if (categories.some((c) => c.toLowerCase().includes(tok))) score += 2;
        else if (haystack.includes(tok)) score += 1;
      }
    }

    if (score > 0) {
      scored.push({
        score,
        item: {
          id,
          name,
          type,
          categories,
          tags: tags.slice(0, 10),
          downloadCount: Number(meta?.download_count ?? 0),
          thumbnailUrl: `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=256`,
        },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.item.downloadCount - a.item.downloadCount);
  return scored.slice(0, Math.max(1, Math.min(20, limit))).map((s) => s.item);
}

export async function downloadPolyHavenAsset(params: {
  type: PolyHavenAssetType;
  assetId: string;
  resolution: '1k' | '2k';
  destDir: string;
}): Promise<{
  assetId: string;
  type: PolyHavenAssetType;
  resolution: string;
  files: DownloadedFileRecord[];
  notes: string[];
}> {
  const { type, assetId, resolution, destDir } = params;
  const manifest = await fetchJsonCached<Record<string, any>>(
    `files_${assetId}`,
    `${API_BASE}/files/${encodeURIComponent(assetId)}`
  );

  const assetOutDir = path.join(destDir, type, assetId);
  fs.mkdirSync(assetOutDir, { recursive: true });

  const downloaded: DownloadedFileRecord[] = [];
  const notes: string[] = [];

  const recordDownload = async (role: string, url: string, relFile: string) => {
    const cleanRel = relFile.replace(/^[/\\]+/, '');
    const outPath = path.resolve(assetOutDir, cleanRel);
    // Keep downloaded include files jailed inside assetOutDir
    if (!outPath.startsWith(path.resolve(assetOutDir))) {
      throw new Error(`Blocked unsafe Poly Haven include path: "${relFile}"`);
    }
    const bytes = await downloadFile(url, outPath);
    downloaded.push({
      role,
      localPath: outPath,
      relativePath: path.relative(destDir, outPath).replace(/\\/g, '/'),
      url,
      bytes,
    });
  };

  if (type === 'hdris') {
    const entry = manifest?.hdri?.[resolution]?.hdr ?? manifest?.hdri?.[resolution]?.exr;
    if (!entry?.url) {
      throw new Error(`No ${resolution} HDR/EXR found for Poly Haven HDRI "${assetId}".`);
    }
    const ext = entry.url.endsWith('.exr') ? 'exr' : 'hdr';
    await recordDownload('hdri', entry.url, `${assetId}_${resolution}.${ext}`);
    notes.push('Load HDRIs with RGBELoader/EXRLoader and prefilter via PMREMGenerator.');
  } else if (type === 'textures') {
    // Prioritize Three.js-native maps: Diffuse + nor_gl (NEVER nor_dx!) + packed arm (AO/Rough/Metal)
    const diffEntry =
      manifest?.Diffuse?.[resolution]?.jpg ??
      manifest?.Diffuse?.[resolution]?.png ??
      manifest?.diffuse?.[resolution]?.jpg;
    if (diffEntry?.url) {
      const ext = diffEntry.url.split('.').pop() || 'jpg';
      await recordDownload('diffuse', diffEntry.url, `${assetId}_diff_${resolution}.${ext}`);
    }

    const norGlEntry =
      manifest?.nor_gl?.[resolution]?.jpg ?? manifest?.nor_gl?.[resolution]?.png;
    if (norGlEntry?.url) {
      const ext = norGlEntry.url.split('.').pop() || 'jpg';
      await recordDownload('nor_gl', norGlEntry.url, `${assetId}_nor_gl_${resolution}.${ext}`);
    } else {
      notes.push('Warning: nor_gl map not published; skipped nor_dx intentionally (DirectX -Y inverted).');
    }

    const armEntry = manifest?.arm?.[resolution]?.jpg ?? manifest?.arm?.[resolution]?.png;
    if (armEntry?.url) {
      const ext = armEntry.url.split('.').pop() || 'jpg';
      await recordDownload('arm', armEntry.url, `${assetId}_arm_${resolution}.${ext}`);
      notes.push('Packed ARM texture downloaded (R=aoMap, G=roughnessMap, B=metalnessMap, NoColorSpace).');
    } else {
      const roughEntry = manifest?.Rough?.[resolution]?.jpg ?? manifest?.rough?.[resolution]?.jpg;
      if (roughEntry?.url) {
        const ext = roughEntry.url.split('.').pop() || 'jpg';
        await recordDownload('roughness', roughEntry.url, `${assetId}_rough_${resolution}.${ext}`);
      }
      const aoEntry = manifest?.AO?.[resolution]?.jpg ?? manifest?.ao?.[resolution]?.jpg;
      if (aoEntry?.url) {
        const ext = aoEntry.url.split('.').pop() || 'jpg';
        await recordDownload('ao', aoEntry.url, `${assetId}_ao_${resolution}.${ext}`);
      }
    }

    if (downloaded.length === 0) {
      throw new Error(`No compatible Three.js PBR maps found at ${resolution} for "${assetId}".`);
    }
  } else if (type === 'models') {
    const gltfEntry = manifest?.gltf?.[resolution]?.gltf;
    if (!gltfEntry?.url) {
      throw new Error(`No ${resolution} glTF package found for Poly Haven model "${assetId}".`);
    }
    const mainFileName = path.basename(new URL(gltfEntry.url).pathname) || `${assetId}_${resolution}.gltf`;
    await recordDownload('gltf', gltfEntry.url, mainFileName);

    // Download all `include` dependencies (.bin + textures) preserving exact relative paths!
    const includes: Record<string, { url?: string }> = gltfEntry.include ?? {};
    for (const [relPath, incMeta] of Object.entries(includes)) {
      if (incMeta?.url) {
        await recordDownload('gltf_dependency', incMeta.url, relPath);
      }
    }
    notes.push(
      `Downloaded glTF model + ${Math.max(0, downloaded.length - 1)} sidecar include dependencies preserving relative paths.`
    );
  }

  return { assetId, type, resolution, files: downloaded, notes };
}
