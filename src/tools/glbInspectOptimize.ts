import fs from 'node:fs';
import { NodeIO, type Document, type mat4 } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  meshopt,
  prune,
  quantize,
  textureCompress,
  weld,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { assertWithinWorkspace } from '../lib/security.js';
import { loadLockedVersions } from '../lib/versions.js';

export interface GlbInspectOptimizeInput {
  filePath: string;
  optimize?: boolean;
  preserveNamedNodes?: boolean;
  textureCompression?: 'webp' | 'none';
  geometryCompression?: 'meshopt' | 'none';
  targetMaxTextureSize?: number;
  outputPath?: string;
  workspaceRoot?: string;
}

export interface GlbInspectionReport {
  filePath: string;
  outputPath: string;
  optimized: boolean;
  bytesBefore: number;
  bytesAfter: number;
  savedPercent: number;
  stats: {
    scenes: number;
    nodes: number;
    namedNodes: string[];
    meshes: number;
    primitives: number;
    triangles: number;
    materials: number;
    textures: number;
    animations: string[];
  };
  spatial: {
    boundingBox: {
      min: [number, number, number];
      max: [number, number, number];
    };
    dimensions: [number, number, number];
    center: [number, number, number];
    suggestedGroundOffsetY: number;
  };
  budgets: {
    glbSizeMb: number;
    maxGlbMb: number;
    triangles: number;
    maxTriangles: number;
    status: 'PASS' | 'WARN_OVER_BUDGET';
  };
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Multiplies a 3D point (x, y, z) by a column-major 4x4 matrix (`mat4`).
 */
function transformPoint(m: mat4, x: number, y: number, z: number): [number, number, number] {
  const tx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const ty = m[1] * x + m[5] * y + m[9] * z + m[13];
  const tz = m[2] * x + m[6] * y + m[10] * z + m[14];
  return [tx, ty, tz];
}

/**
 * Computes exact World-Matrix Axis-Aligned Bounding Box across all scene nodes
 * using `node.getWorldMatrix()` so Blender Z-up rotations and 100x FBX scales are accounted for.
 */
function computeWorldBoundingBox(doc: Document): {
  min: [number, number, number];
  max: [number, number, number];
  triangles: number;
  primitives: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let triangles = 0;
  let primitives = 0;

  const root = doc.getRoot();
  const nodes = root.listNodes();

  for (const node of nodes) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const worldMat = node.getWorldMatrix();

    for (const prim of mesh.listPrimitives()) {
      primitives += 1;
      const indices = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      if (indices) {
        triangles += Math.floor(indices.getCount() / 3);
      } else if (pos) {
        triangles += Math.floor(pos.getCount() / 3);
      }

      if (!pos) continue;
      const count = pos.getCount();
      const v: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < count; i++) {
        pos.getElement(i, v);
        const [wx, wy, wz] = transformPoint(worldMat, v[0], v[1], v[2]);
        if (wx < minX) minX = wx;
        if (wy < minY) minY = wy;
        if (wz < minZ) minZ = wz;
        if (wx > maxX) maxX = wx;
        if (wy > maxY) maxY = wy;
        if (wz > maxZ) maxZ = wz;
      }
    }
  }

  if (!Number.isFinite(minX)) {
    return { min: [0, 0, 0], max: [0, 0, 0], triangles, primitives };
  }
  return {
    min: [round4(minX), round4(minY), round4(minZ)],
    max: [round4(maxX), round4(maxY), round4(maxZ)],
    triangles,
    primitives,
  };
}

export async function glbInspectAndOptimize(
  input: GlbInspectOptimizeInput
): Promise<GlbInspectionReport> {
  const filePath = assertWithinWorkspace(input.filePath, input.workspaceRoot);
  if (!fs.existsSync(filePath)) {
    throw new Error(`GLB/glTF file not found: ${filePath}`);
  }

  const outputPath = input.outputPath
    ? assertWithinWorkspace(input.outputPath, input.workspaceRoot)
    : filePath;

  const bytesBefore = fs.statSync(filePath).size;

  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });

  const doc = await io.read(filePath);
  const preserveNamedNodes = input.preserveNamedNodes ?? true;
  const doOptimize = input.optimize ?? true;

  if (doOptimize) {
    const texMode = input.textureCompression ?? 'webp';
    const geoMode = input.geometryCompression ?? 'meshopt';
    const maxTex = input.targetMaxTextureSize ?? 1024;

    const transforms: any[] = [
      dedup(),
      weld(),
      prune({ keepLeaves: preserveNamedNodes, keepAttributes: false }),
    ];

    if (texMode === 'webp' && doc.getRoot().listTextures().length > 0) {
      transforms.push(
        textureCompress({
          encoder: sharp,
          targetFormat: 'webp',
          resize: [maxTex, maxTex],
          quality: 82,
        })
      );
    }

    if (geoMode === 'meshopt') {
      transforms.push(quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    }

    await doc.transform(...transforms);
    await io.write(outputPath, doc);
  }

  const bytesAfter = fs.existsSync(outputPath) ? fs.statSync(outputPath).size : bytesBefore;
  const savedPercent =
    bytesBefore > 0 ? Math.round(((bytesBefore - bytesAfter) / bytesBefore) * 1000) / 10 : 0;

  // Compute World-Matrix Bounding Box AFTER optimization
  const root = doc.getRoot();
  const namedNodes = root
    .listNodes()
    .map((n) => n.getName())
    .filter((n) => Boolean(n && n.trim()));

  const { min, max, triangles, primitives } = computeWorldBoundingBox(doc);
  const dimensions: [number, number, number] = [
    round4(max[0] - min[0]),
    round4(max[1] - min[1]),
    round4(max[2] - min[2]),
  ];
  const center: [number, number, number] = [
    round4((min[0] + max[0]) / 2),
    round4((min[1] + max[1]) / 2),
    round4((min[2] + max[2]) / 2),
  ];
  const suggestedGroundOffsetY = round4(-min[1]);

  const versions = loadLockedVersions();
  const glbSizeMb = Math.round((bytesAfter / (1024 * 1024)) * 1000) / 1000;
  const overBudget =
    glbSizeMb > versions.budgets.tier1.maxGlbMb ||
    triangles > versions.budgets.tier1.maxTriangles;

  return {
    filePath,
    outputPath,
    optimized: doOptimize,
    bytesBefore,
    bytesAfter,
    savedPercent,
    stats: {
      scenes: root.listScenes().length,
      nodes: root.listNodes().length,
      namedNodes: namedNodes.slice(0, 60),
      meshes: root.listMeshes().length,
      primitives,
      triangles,
      materials: root.listMaterials().length,
      textures: root.listTextures().length,
      animations: root.listAnimations().map((a) => a.getName() || 'unnamed'),
    },
    spatial: {
      boundingBox: { min, max },
      dimensions,
      center,
      suggestedGroundOffsetY,
    },
    budgets: {
      glbSizeMb,
      maxGlbMb: versions.budgets.tier1.maxGlbMb,
      triangles,
      maxTriangles: versions.budgets.tier1.maxTriangles,
      status: overBudget ? 'WARN_OVER_BUDGET' : 'PASS',
    },
  };
}
