#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { RootsListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { setDynamicWorkspaceRoots } from './lib/security.js';
import { autopilotDoctor } from './tools/autopilotDoctor.js';
import { glbInspectAndOptimize } from './tools/glbInspectOptimize.js';
import { polyhavenFetchAsset } from './tools/polyhavenFetch.js';
import { scaffoldSceneTier } from './tools/scaffoldScene.js';
import { sceneAuditVisual } from './tools/sceneAuditVisual.js';
import { sceneRegressionBaseline } from './tools/sceneRegressionBaseline.js';
import { runSceneStaticAudit } from './tools/sceneStaticAudit.js';

const server = new McpServer({
  name: 'threejs-autopilot',
  version: '3.0.0',
});

async function refreshClientRoots() {
  try {
    const caps = server.server.getClientCapabilities();
    if (!caps?.roots) return;
    const res = await server.server.listRoots();
    if (Array.isArray(res?.roots)) {
      setDynamicWorkspaceRoots(res.roots.map((r) => r.uri));
    }
  } catch {
    // Host does not expose roots/list; fall back gracefully
  }
}

server.server.oninitialized = () => {
  void refreshClientRoots();
};
server.server.setNotificationHandler(RootsListChangedNotificationSchema, async () => {
  await refreshClientRoots();
});

function okJson(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errJson(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: message }, null, 2) }],
  };
}

// Tool 1: scaffold_scene_tier
server.registerTool(
  'scaffold_scene_tier',
  {
    title: 'Scaffold Three.js Scene Tier',
    description:
      'Scaffolds a production-hardened Three.js scene (Tier 1 R3F/WebGL2, Tier 2 WebGPU+TSL, or Tier 3 WebGPUPathTracer) in vite or single-html mode using locked versions from templates/versions.json, portable auditBridge.js, and optional OIDN neural weights.',
    inputSchema: {
      targetDir: z.string().describe('Destination directory inside the active workspace'),
      tier: z.enum(['tier1_r3f', 'tier2_webgpu', 'tier3_pathtrace']),
      mode: z.enum(['vite', 'single-html']).default('vite'),
      includeOidnWeights: z.boolean().optional().default(false),
      typescript: z.boolean().optional().default(true),
    },
  },
  async (args) => {
    try {
      const result = await scaffoldSceneTier(args);
      return okJson(result);
    } catch (err) {
      return errJson(err);
    }
  }
);

// Tool 2: polyhaven_fetch_asset
server.registerTool(
  'polyhaven_fetch_asset',
  {
    title: 'Poly Haven CC0 Asset Fetcher',
    description:
      'Searches or downloads CC0 HDRIs, PBR textures (guaranteed OpenGL nor_gl + packed ARM maps), and glTF models (with full include dependencies) from the official Poly Haven API with 12h local caching.',
    inputSchema: {
      action: z.enum(['search', 'download']),
      type: z.enum(['hdris', 'textures', 'models']),
      query: z.string().optional().describe('Search keywords when action="search"'),
      assetId: z.string().optional().describe('Exact Poly Haven asset ID when action="download"'),
      resolution: z.enum(['1k', '2k']).optional().default('1k'),
      destDir: z.string().optional().default('public/assets'),
      limit: z.number().int().min(1).max(20).optional().default(8),
    },
  },
  async (args) => {
    try {
      const result = await polyhavenFetchAsset(args);
      return okJson(result);
    } catch (err) {
      return errJson(err);
    }
  }
);

// Tool 3: glb_inspect_and_optimize
server.registerTool(
  'glb_inspect_and_optimize',
  {
    title: 'GLB Spatial Inspector & Optimizer',
    description:
      'Optimizes .glb/.gltf models using pure Node.js WebP (sharp) + Meshopt (zero external binaries), preserves named animated nodes, and computes exact World-Matrix Box3 dimensions + suggestedGroundOffsetY.',
    inputSchema: {
      filePath: z.string().describe('Path to input .glb/.gltf inside workspace'),
      optimize: z.boolean().optional().default(true),
      preserveNamedNodes: z.boolean().optional().default(true),
      textureCompression: z.enum(['webp', 'none']).optional().default('webp'),
      geometryCompression: z.enum(['meshopt', 'none']).optional().default('meshopt'),
      targetMaxTextureSize: z.number().int().min(128).max(4096).optional().default(1024),
      outputPath: z.string().optional().describe('Optional separate output path inside workspace'),
    },
  },
  async (args) => {
    try {
      const result = await glbInspectAndOptimize(args);
      return okJson(result);
    } catch (err) {
      return errJson(err);
    }
  }
);

// Tool 4: scene_audit_visual
server.registerTool(
  'scene_audit_visual',
  {
    title: 'Closed-Loop Visual & NDC Framing Audit',
    description:
      'Launches an auto-managed ephemeral server + system Chrome/Edge browser with ?__audit=1, probes GPU/WebGPU, captures multi-angle shots, runs NDC framing + ground-contact + exposure/histogram + pixel-diff checks, writes audit-report.html, and returns a compact (<250 KB) WebP contact sheet.',
    inputSchema: {
      url: z.string().optional().describe('Optional loopback http(s)://localhost URL'),
      projectDir: z
        .string()
        .optional()
        .describe('Workspace directory for auto-managed ephemeral Vite/static server'),
      entryHtml: z.string().optional().default('index.html'),
      mode: z.enum(['raster', 'pathtrace']).optional().default('raster'),
      heroObjectName: z.string().optional().default('HeroSubject'),
      floorY: z.number().optional().default(0),
      waitSamples: z.number().int().min(1).max(256).optional().default(24),
      viewport: z
        .object({
          width: z.number().int().min(320).max(2560).default(1280),
          height: z.number().int().min(240).max(1440).default(720),
        })
        .optional(),
      shots: z
        .array(
          z.object({
            name: z.string(),
            position: z.tuple([z.number(), z.number(), z.number()]),
            target: z.tuple([z.number(), z.number(), z.number()]),
          })
        )
        .optional(),
    },
  },
  async (args) => {
    try {
      const result = await sceneAuditVisual(args);
      const { contactSheetWebpBase64, ...jsonReport } = result;
      return {
        content: [
          { type: 'text' as const, text: JSON.stringify(jsonReport, null, 2) },
          {
            type: 'image' as const,
            data: contactSheetWebpBase64,
            mimeType: 'image/webp',
          },
        ],
      };
    } catch (err) {
      return errJson(err);
    }
  }
);

// Tool 5: scene_static_audit (NEW v3.0)
server.registerTool(
  'scene_static_audit',
  {
    title: 'Instant Three.js Anti-Slop Static Auditor',
    description:
      'Runs an instant (<50ms) static analysis across a Three.js/R3F/WebGPU project to catch deprecated APIs, wide-angle FOV > 60° slop, AmbientLight > 0.15, DirectX nor_dx maps, Tier-3 TSL violations, unbounded DPR, setState in useFrame, and missing dispose()/context-loss handlers.',
    inputSchema: {
      projectDir: z.string().describe('Project directory or single HTML file inside workspace'),
    },
  },
  async (args) => {
    try {
      const result = runSceneStaticAudit(args);
      return okJson(result);
    } catch (err) {
      return errJson(err);
    }
  }
);

// Tool 6: scene_regression_baseline (NEW v3.0)
server.registerTool(
  'scene_regression_baseline',
  {
    title: 'Golden Visual Regression Baseline',
    description:
      'Saves visually verified screenshots & draw-call metrics as a golden baseline (action="save") or compares the latest scene_audit_visual run against the golden baseline (action="compare") to catch silent visual or performance regressions.',
    inputSchema: {
      action: z.enum(['save', 'compare']),
      projectDir: z.string().describe('Project directory containing .threejs-audit/'),
      maxPixelDiffPercent: z.number().min(0.1).max(50).optional().default(3.5),
    },
  },
  async (args) => {
    try {
      const result = await sceneRegressionBaseline(args);
      return okJson(result);
    } catch (err) {
      return errJson(err);
    }
  }
);

// Tool 7: autopilot_doctor (NEW v3.0)
server.registerTool(
  'autopilot_doctor',
  {
    title: 'Three.js Autopilot Environment Doctor',
    description:
      'Checks Node.js >= 20, locked versions, system Chrome/Edge/Brave availability, Antigravity plugin installation, OIDN weights cache, and optional live headless WebGPU/WebGL capability probe.',
    inputSchema: {
      probeGpu: z.boolean().optional().default(false),
    },
  },
  async (args) => {
    try {
      const result = await autopilotDoctor(args);
      return okJson(result);
    } catch (err) {
      return errJson(err);
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[threejs-autopilot MCP fatal]', err);
  process.exit(1);
});
