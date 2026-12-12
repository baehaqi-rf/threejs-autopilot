import fs from 'node:fs';
import path from 'node:path';

export interface AuditReportPayload {
  iteration: number;
  url: string;
  timestamp: string;
  overallStatus: 'PASS' | 'WARN' | 'FAIL';
  contactSheetBase64: string;
  gpuCapabilities: Record<string, unknown>;
  rendererInfo: Record<string, unknown>;
  framingAudit: Record<string, unknown>;
  imageHeuristics: Record<string, unknown>;
  budgetVerdicts: Array<{ metric: string; actual: number; limit: number; status: string }>;
  consoleErrors: string[];
  webgpuValidationErrors: string[];
  failedNetworkRequests: string[];
  savedFullResPaths: string[];
}

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a self-contained dark-mode HTML visual audit report saved alongside PNGs
 * inside `.threejs-audit/audit-report.html`.
 */
export function writeAuditHtmlReport(auditDir: string, payload: AuditReportPayload): string {
  const reportPath = path.join(auditDir, 'audit-report.html');
  const badgeColor =
    payload.overallStatus === 'PASS'
      ? '#10b981'
      : payload.overallStatus === 'WARN'
        ? '#f59e0b'
        : '#ef4444';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Three.js Autopilot Visual Audit — Iteration ${payload.iteration}</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 28px; background: #0b0f19; color: #e2e8f0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; line-height: 1.5; }
    .wrap { max-width: 1180px; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: center; gap: 16px; border-bottom: 1px solid #1e293b; padding-bottom: 16px; margin-bottom: 24px; }
    h1 { margin: 0; font-size: 22px; color: #f8fafc; }
    .meta { color: #94a3b8; font-size: 13px; }
    .badge { padding: 6px 14px; border-radius: 999px; font-weight: 700; font-size: 13px; background: ${badgeColor}22; color: ${badgeColor}; border: 1px solid ${badgeColor}66; }
    .card { background: #111827; border: 1px solid #1f2937; border-radius: 14px; padding: 18px; margin-bottom: 20px; }
    .card h2 { margin: 0 0 12px; font-size: 15px; color: #38bdf8; letter-spacing: 0.02em; text-transform: uppercase; }
    .sheet { width: 100%; border-radius: 10px; border: 1px solid #1f2937; display: block; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; }
    pre { margin: 0; padding: 12px; background: #0b1120; border-radius: 8px; overflow-x: auto; font-size: 12px; color: #cbd5e1; border: 1px solid #1e293b; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #1e293b; }
    th { color: #94a3b8; font-weight: 600; }
    .ok { color: #34d399; font-weight: 600; }
    .warn { color: #fbbf24; font-weight: 600; }
    .fail { color: #f87171; font-weight: 600; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Three.js Autopilot v3.0 — Visual &amp; NDC Framing Audit</h1>
        <div class="meta">Iteration #${payload.iteration} · ${esc(payload.url)} · ${esc(payload.timestamp)}</div>
      </div>
      <div class="badge">${esc(payload.overallStatus)}</div>
    </header>

    <div class="card">
      <h2>Contact Sheet (WebP)</h2>
      <img class="sheet" src="data:image/webp;base64,${payload.contactSheetBase64}" alt="Visual audit contact sheet" />
    </div>

    <div class="grid">
      <div class="card">
        <h2>NDC Framing &amp; Ground Contact</h2>
        <pre>${esc(JSON.stringify(payload.framingAudit, null, 2))}</pre>
      </div>
      <div class="card">
        <h2>Renderer &amp; GPU Telemetry</h2>
        <pre>${esc(JSON.stringify({ gpuCapabilities: payload.gpuCapabilities, rendererInfo: payload.rendererInfo }, null, 2))}</pre>
      </div>
    </div>

    <div class="grid">
      <div class="card">
        <h2>Image &amp; Exposure Heuristics</h2>
        <pre>${esc(JSON.stringify(payload.imageHeuristics, null, 2))}</pre>
      </div>
      <div class="card">
        <h2>Performance Budgets</h2>
        ${
          payload.budgetVerdicts.length === 0
            ? '<div class="meta">No budget checks triggered.</div>'
            : `<table><thead><tr><th>Metric</th><th>Actual</th><th>Limit</th><th>Status</th></tr></thead><tbody>${payload.budgetVerdicts
                .map(
                  (b) =>
                    `<tr><td>${esc(b.metric)}</td><td>${esc(b.actual)}</td><td>${esc(b.limit)}</td><td class="${b.status === 'PASS' ? 'ok' : 'warn'}">${esc(b.status)}</td></tr>`
                )
                .join('')}</tbody></table>`
        }
      </div>
    </div>

    <div class="card">
      <h2>Runtime Errors &amp; Network Integrity</h2>
      <pre>${esc(
        JSON.stringify(
          {
            consoleErrors: payload.consoleErrors,
            webgpuValidationErrors: payload.webgpuValidationErrors,
            failedNetworkRequests: payload.failedNetworkRequests,
            savedFullResPaths: payload.savedFullResPaths,
          },
          null,
          2
        )
      )}</pre>
    </div>
  </div>
</body>
</html>`;

  fs.mkdirSync(auditDir, { recursive: true });
  fs.writeFileSync(reportPath, html, 'utf8');
  return reportPath;
}
