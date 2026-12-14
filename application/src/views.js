const os = require('os');

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getMajorVersion(appVersion) {
  const match = String(appVersion || '').match(/^(\d+)/);
  return match ? Number.parseInt(match[1], 10) : 1;
}

/**
 * Legacy UI is served on the initial v1 Blue environment;
 * Green (and v2+ releases) serve the modern feature-rich UI.
 */
function isModernExperience(config) {
  const slot = String(config.environmentSlot || '').toLowerCase();
  if (slot === 'green') {
    return true;
  }
  return getMajorVersion(config.appVersion) >= 2 && config.enableNewUi !== false;
}

function getSlotLabel(environmentSlot) {
  const normalized = String(environmentSlot || '').trim().toUpperCase();
  return `${normalized || 'LOCAL'} ENVIRONMENT`;
}

function renderLegacyBluePage(config) {
  const safeVersion = escapeHtml(config.appVersion);
  const safeSha = escapeHtml(config.gitSha);
  const safeBuildTime = escapeHtml(config.buildTime);
  const safeHost = escapeHtml(os.hostname());
  const safeSlotLabel = escapeHtml(getSlotLabel(config.environmentSlot));
  const uptime = Number(process.uptime().toFixed(1));

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>v${safeVersion} - ${safeSlotLabel} (Classic Edition)</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Georgia, "Times New Roman", serif;
      background: #e2e8f0;
      color: #1e293b;
    }
    .topbar {
      background: #1d4ed8;
      color: #ffffff;
      padding: 14px 24px;
      border-bottom: 4px solid #1e3a8a;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .topbar strong { font-size: 1.15rem; }
    .badge {
      background: #eff6ff;
      color: #1e3a8a;
      padding: 4px 12px;
      border-radius: 4px;
      font-family: Arial, sans-serif;
      font-size: 0.85rem;
      font-weight: bold;
    }
    .wrapper {
      max-width: 720px;
      margin: 36px auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      padding: 28px 32px;
    }
    h1 {
      margin-top: 0;
      color: #1e3a8a;
      font-size: 1.65rem;
      border-bottom: 2px solid #e2e8f0;
      padding-bottom: 10px;
    }
    .notice {
      background: #eff6ff;
      border-left: 4px solid #2563eb;
      padding: 10px 14px;
      margin: 16px 0 22px;
      font-family: Arial, sans-serif;
      font-size: 0.92rem;
      color: #1e40af;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-family: Arial, sans-serif;
      font-size: 0.92rem;
    }
    th, td {
      text-align: left;
      padding: 10px 12px;
      border: 1px solid #cbd5e1;
    }
    th {
      background: #f1f5f9;
      width: 36%;
      color: #334155;
    }
    .features-list {
      margin: 22px 0;
      padding-left: 20px;
      font-family: Arial, sans-serif;
      line-height: 1.8;
    }
    .links {
      margin-top: 22px;
      padding-top: 16px;
      border-top: 1px solid #e2e8f0;
      font-family: Arial, sans-serif;
      font-size: 0.9rem;
    }
    .links a {
      color: #1d4ed8;
      margin-right: 16px;
    }
  </style>
</head>
<body>
  <div class="topbar">
    <strong>Blue-Green Portal &mdash; Classic v${safeVersion}</strong>
    <span class="badge">${safeSlotLabel}</span>
  </div>
  <div class="wrapper">
    <h1>Production Web Application (Legacy Edition)</h1>
    <div class="notice">
      Running baseline release <strong>v${safeVersion}</strong> on the classic static layout with core endpoints only.
    </div>
    <table>
      <tr><th>Release Version</th><td>v${safeVersion}</td></tr>
      <tr><th>Environment Slot</th><td>${safeSlotLabel}</td></tr>
      <tr><th>Build SHA</th><td><code>${safeSha}</code></td></tr>
      <tr><th>Build Time</th><td>${safeBuildTime}</td></tr>
      <tr><th>Instance Hostname</th><td><code>${safeHost}</code></td></tr>
      <tr><th>Process Uptime</th><td>${uptime}s</td></tr>
    </table>
    <ul class="features-list">
      <li>Basic Static Status Page</li>
      <li>Core <code>/health</code> and <code>/version</code> Endpoints</li>
    </ul>
    <div class="links">
      <strong>Endpoints:</strong>
      <a href="/health">/health</a>
      <a href="/version">/version</a>
    </div>
  </div>
</body>
</html>`;
}

function renderModernGreenPage(config) {
  const slot = String(config.environmentSlot || '').toLowerCase();
  const isGreen = slot === 'green';
  const accent = isGreen ? '#10b981' : '#3b82f6';
  const accentSoft = isGreen ? 'rgba(16, 185, 129, 0.16)' : 'rgba(59, 130, 246, 0.16)';
  const accentGlow = isGreen ? 'rgba(16, 185, 129, 0.28)' : 'rgba(59, 130, 246, 0.28)';
  const gradientText = isGreen
    ? 'linear-gradient(135deg, #34d399 0%, #2dd4bf 100%)'
    : 'linear-gradient(135deg, #60a5fa 0%, #38bdf8 100%)';

  const safeVersion = escapeHtml(config.appVersion);
  const safeSha = escapeHtml(config.gitSha);
  const safeBuildTime = escapeHtml(config.buildTime);
  const safeHost = escapeHtml(os.hostname());
  const safeNode = escapeHtml(process.version);
  const safeSlotLabel = escapeHtml(getSlotLabel(config.environmentSlot));
  const uptime = Number(process.uptime().toFixed(1));

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>v${safeVersion} - ${safeSlotLabel} | Next-Gen Cloud App</title>
  <style>
    :root {
      --bg: #070d17;
      --card: rgba(15, 23, 42, 0.82);
      --border: rgba(148, 163, 184, 0.18);
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: ${accent};
      --accent-soft: ${accentSoft};
      --accent-glow: ${accentGlow};
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      color: var(--text);
      background:
        radial-gradient(900px circle at 12% 8%, var(--accent-glow), transparent 45%),
        radial-gradient(700px circle at 88% 15%, rgba(14, 165, 233, 0.15), transparent 45%),
        var(--bg);
      padding: 28px 20px 48px;
    }
    .container { max-width: 1080px; margin: 0 auto; }
    .nav {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 14px;
      padding: 16px 22px;
      border-radius: 16px;
      background: var(--card);
      border: 1px solid var(--border);
      backdrop-filter: blur(12px);
    }
    .brand { display: flex; align-items: center; gap: 12px; font-weight: 700; font-size: 1.05rem; }
    .pulse {
      width: 11px; height: 11px; border-radius: 999px;
      background: var(--accent);
      box-shadow: 0 0 0 0 var(--accent-glow);
      animation: ping 1.8s infinite;
    }
    @keyframes ping {
      0% { box-shadow: 0 0 0 0 var(--accent-glow); }
      70% { box-shadow: 0 0 0 10px rgba(16, 185, 129, 0); }
      100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0); }
    }
    .badges { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    .pill {
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 0.82rem;
      font-weight: 600;
      background: var(--accent-soft);
      color: var(--accent);
      border: 1px solid var(--accent);
    }
    .pill-muted {
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 0.82rem;
      background: rgba(148, 163, 184, 0.12);
      color: #cbd5e1;
      border: 1px solid var(--border);
    }
    .hero {
      margin-top: 26px;
      padding: 34px 32px;
      border-radius: 20px;
      background: var(--card);
      border: 1px solid var(--border);
      display: grid;
      grid-template-columns: 1.5fr 1fr;
      gap: 24px;
      align-items: center;
    }
    @media (max-width: 820px) { .hero { grid-template-columns: 1fr; } }
    .hero h1 {
      margin: 0 0 10px;
      font-size: 2.2rem;
      line-height: 1.15;
      background: ${gradientText};
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .hero p { margin: 0 0 20px; color: var(--muted); line-height: 1.6; }
    .cta-row { display: flex; gap: 12px; flex-wrap: wrap; }
    .btn {
      cursor: pointer;
      border: 1px solid var(--accent);
      background: var(--accent);
      color: #04130d;
      font-weight: 700;
      padding: 10px 18px;
      border-radius: 10px;
      font-size: 0.9rem;
      transition: transform 0.15s ease, opacity 0.15s ease;
    }
    .btn:hover { transform: translateY(-1px); opacity: 0.92; }
    .btn-ghost {
      background: rgba(148, 163, 184, 0.1);
      color: var(--text);
      border: 1px solid var(--border);
    }
    .meta-box {
      background: rgba(2, 6, 23, 0.55);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 18px;
      font-size: 0.88rem;
      line-height: 1.85;
      color: #cbd5e1;
    }
    .meta-box code { color: var(--accent); font-weight: 600; }
    .kpi-grid {
      margin-top: 20px;
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 14px;
    }
    @media (max-width: 820px) { .kpi-grid { grid-template-columns: repeat(2, 1fr); } }
    .kpi {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px 18px;
    }
    .kpi-label { font-size: 0.78rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .kpi-value { margin-top: 6px; font-size: 1.35rem; font-weight: 700; color: var(--text); }
    .kpi-sub { margin-top: 4px; font-size: 0.8rem; color: var(--accent); }
    .section-title { margin: 28px 0 14px; font-size: 1.15rem; font-weight: 700; color: #e2e8f0; }
    .features-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 14px;
    }
    @media (max-width: 820px) { .features-grid { grid-template-columns: 1fr; } }
    .feature-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 18px;
      transition: border-color 0.2s ease, transform 0.2s ease;
    }
    .feature-card:hover { border-color: var(--accent); transform: translateY(-2px); }
    .feature-tag {
      display: inline-block;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--accent-soft);
      color: var(--accent);
      margin-bottom: 10px;
    }
    .feature-card h3 { margin: 0 0 6px; font-size: 1rem; }
    .feature-card p { margin: 0; font-size: 0.86rem; color: var(--muted); line-height: 1.55; }
    .inspector {
      margin-top: 22px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px;
    }
    .inspector-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 12px;
    }
    .tab-row { display: flex; gap: 8px; flex-wrap: wrap; }
    .tab-btn {
      cursor: pointer;
      padding: 6px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: rgba(15, 23, 42, 0.9);
      color: #cbd5e1;
      font-size: 0.84rem;
      font-weight: 600;
    }
    .tab-btn.active { border-color: var(--accent); color: var(--accent); background: var(--accent-soft); }
    pre {
      margin: 0;
      padding: 14px;
      border-radius: 10px;
      background: #020617;
      border: 1px solid var(--border);
      color: #a7f3d0;
      font-size: 0.82rem;
      overflow-x: auto;
      max-height: 240px;
    }
  </style>
</head>
<body>
  <div class="container">
    <nav class="nav">
      <div class="brand">
        <span class="pulse"></span>
        <span>Blue-Green Cloud Platform</span>
      </div>
      <div class="badges">
        <span class="pill">${safeSlotLabel}</span>
        <span class="pill-muted">v${safeVersion}</span>
        <span class="pill-muted">SHA: ${safeSha}</span>
      </div>
    </nav>

    <section class="hero">
      <div>
        <h1>Next-Gen Production Release v${safeVersion}</h1>
        <p>
          Deployed via automated GitHub Actions CI/CD + IAM OIDC onto AWS Elastic Beanstalk with pre-swap smoke validation, Prometheus telemetry, and instant CNAME rollback.
        </p>
        <div class="cta-row">
          <button class="btn" onclick="runLiveProbe()">Run Live Health Probe</button>
          <a class="btn btn-ghost" href="/api/features" style="text-decoration:none;">JSON Features API</a>
          <a class="btn btn-ghost" href="/metrics" style="text-decoration:none;">Prometheus /metrics</a>
        </div>
      </div>
      <div class="meta-box">
        <div><strong>Active Slot:</strong> <code>${safeSlotLabel}</code></div>
        <div><strong>Version:</strong> <code>v${safeVersion}</code></div>
        <div><strong>Git Commit:</strong> <code>${safeSha}</code></div>
        <div><strong>Build Time:</strong> ${safeBuildTime}</div>
        <div><strong>Instance Host:</strong> <code>${safeHost}</code></div>
        <div><strong>Runtime:</strong> ${safeNode}</div>
      </div>
    </section>

    <section class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Health Status</div>
        <div class="kpi-value" id="kpi-health">HEALTHY</div>
        <div class="kpi-sub" id="kpi-latency">Probe ready</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Active Release</div>
        <div class="kpi-value">v${safeVersion}</div>
        <div class="kpi-sub">Build ${safeSha}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Server Uptime</div>
        <div class="kpi-value" id="kpi-uptime">${uptime}s</div>
        <div class="kpi-sub">Zero-downtime CNAME ready</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Observability</div>
        <div class="kpi-value">Prometheus</div>
        <div class="kpi-sub">+ CloudWatch Alarms</div>
      </div>
    </section>

    <div class="section-title">New Capabilities in Next-Gen Edition</div>
    <section class="features-grid">
      <div class="feature-card">
        <span class="feature-tag">ZERO-TOUCH CD</span>
        <h3>Automated Blue-Green Swap</h3>
        <p>Deploys to the inactive Elastic Beanstalk slot, verifies health, and promotes via CNAME swap.</p>
      </div>
      <div class="feature-card">
        <span class="feature-tag">INTERACTIVE</span>
        <h3>Live Telemetry Inspector</h3>
        <p>Test <code>/health</code>, <code>/version</code>, <code>/api/info</code>, and <code>/api/features</code> live from the dashboard.</p>
      </div>
      <div class="feature-card">
        <span class="feature-tag">OBSERVABILITY</span>
        <h3>Prometheus Instrumentation</h3>
        <p>Exports HTTP counters, error rates, and p50/p95/p99 latency histograms via <code>prom-client</code>.</p>
      </div>
      <div class="feature-card">
        <span class="feature-tag">RESILIENCE</span>
        <h3>Graceful ALB Draining</h3>
        <p>Handles <code>SIGTERM</code> by returning 503 on <code>/health</code> so the ALB drains active requests cleanly.</p>
      </div>
      <div class="feature-card">
        <span class="feature-tag">SECURITY</span>
        <h3>Passwordless IAM OIDC</h3>
        <p>Uses short-lived STS tokens via GitHub OIDC instead of long-lived static AWS access keys.</p>
      </div>
      <div class="feature-card">
        <span class="feature-tag">SAFETY</span>
        <h3>Instant Auto-Rollback</h3>
        <p>Retains the previous slot warm and automatically reverts CNAMEs if post-swap smoke tests fail.</p>
      </div>
    </section>

    <section class="inspector">
      <div class="inspector-bar">
        <strong>Live API Response Inspector</strong>
        <div class="tab-row">
          <button class="tab-btn active" onclick="inspectEndpoint('/health', this)">/health</button>
          <button class="tab-btn" onclick="inspectEndpoint('/version', this)">/version</button>
          <button class="tab-btn" onclick="inspectEndpoint('/api/info', this)">/api/info</button>
          <button class="tab-btn" onclick="inspectEndpoint('/api/features', this)">/api/features</button>
        </div>
      </div>
      <pre id="inspector-output">Loading /health...</pre>
    </section>
  </div>

  <script>
    async function inspectEndpoint(path, btn) {
      if (btn) {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      }
      const out = document.getElementById('inspector-output');
      const start = performance.now();
      try {
        const res = await fetch(path);
        const ms = (performance.now() - start).toFixed(1);
        const data = await res.json();
        out.textContent = 'HTTP ' + res.status + ' (' + ms + ' ms)\\n\\n' + JSON.stringify(data, null, 2);
        if (path === '/health' && data.uptimeSeconds !== undefined) {
          document.getElementById('kpi-uptime').textContent = data.uptimeSeconds + 's';
          document.getElementById('kpi-health').textContent = String(data.status || 'healthy').toUpperCase();
          document.getElementById('kpi-latency').textContent = 'Last probe: ' + ms + ' ms';
        }
      } catch (err) {
        out.textContent = 'Error fetching ' + path + ': ' + err.message;
      }
    }

    async function runLiveProbe() {
      const firstBtn = document.querySelector('.tab-btn');
      await inspectEndpoint('/health', firstBtn);
    }

    inspectEndpoint('/health', document.querySelector('.tab-btn'));
  </script>
</body>
</html>`;
}

function renderHomePage(config) {
  return isModernExperience(config)
    ? renderModernGreenPage(config)
    : renderLegacyBluePage(config);
}

module.exports = {
  isModernExperience,
  renderHomePage
};
