import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  GitBranch,
  Globe,
  RefreshCw,
  Server,
  Smartphone,
  Terminal,
} from 'lucide-react';
import {
  getSavedBackendUrl,
  isBackendLikelyAvailable,
  isStaticGitHubPagesHost,
  resolveApiUrl,
  saveBackendUrl,
} from '../utils/runtimeEnv';

interface GitHubHostViewProps {
  onOpenPhoneStandalone: () => void;
  onOpenRayBanMeta: () => void;
  onBackendUrlChanged: (url: string) => void;
}

interface HealthCheckState {
  status: 'checking' | 'connected' | 'static';
  visionConfigured: boolean;
  glassesBridge: boolean;
  checkedTarget: string;
}

const GITHUB_PUSH_COMMANDS = `git init
git add .
git commit -m "Deploy ChessLens"
git branch -M main
git remote add origin https://github.com/<your-username>/chesslens.git
git push -u origin main`;

const LOCAL_FULLSTACK_COMMANDS = `cp .env.example .env
# Add your GEMINI_API_KEY inside .env
npm install
npm run dev`;

export const GitHubHostView: React.FC<GitHubHostViewProps> = ({
  onOpenPhoneStandalone,
  onOpenRayBanMeta,
  onBackendUrlChanged,
}) => {
  const [backendInput, setBackendInput] = useState<string>(() => getSavedBackendUrl());
  const [savedBackend, setSavedBackend] = useState<string>(() => getSavedBackendUrl());
  const [urlError, setUrlError] = useState<string | null>(null);
  const [urlSavedNotice, setUrlSavedNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthCheckState>({
    status: 'checking',
    visionConfigured: false,
    glassesBridge: false,
    checkedTarget: 'current host',
  });

  const isGitHubPages =
    typeof window !== 'undefined' && isStaticGitHubPagesHost(window.location.hostname);

  const probeBackend = useCallback(async (targetBackendUrl: string) => {
    if (!isBackendLikelyAvailable(targetBackendUrl)) {
      setHealth({
        status: 'static',
        visionConfigured: false,
        glassesBridge: false,
        checkedTarget: targetBackendUrl || 'GitHub Pages static bundle',
      });
      return;
    }

    setHealth((prev) => ({
      ...prev,
      status: 'checking',
      checkedTarget: targetBackendUrl || 'current host',
    }));
    try {
      const res = await fetch(resolveApiUrl('/api/health', targetBackendUrl), {
        method: 'GET',
      });
      if (!res.ok) {
        setHealth({
          status: 'static',
          visionConfigured: false,
          glassesBridge: false,
          checkedTarget: targetBackendUrl || 'current host',
        });
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        visionConfigured?: boolean;
        glassesBridge?: boolean;
      };
      setHealth({
        status: data.ok ? 'connected' : 'static',
        visionConfigured: Boolean(data.visionConfigured),
        glassesBridge: Boolean(data.glassesBridge),
        checkedTarget: targetBackendUrl || 'current host',
      });
    } catch {
      setHealth({
        status: 'static',
        visionConfigured: false,
        glassesBridge: false,
        checkedTarget: targetBackendUrl || 'current host',
      });
    }
  }, []);

  useEffect(() => {
    void probeBackend(savedBackend);
  }, [savedBackend, probeBackend]);

  const handleSaveBackend = (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    setUrlSavedNotice(null);
    const result = saveBackendUrl(backendInput);
    if (!result.valid) {
      setUrlError(result.error ?? 'Invalid server URL.');
      return;
    }
    setSavedBackend(result.normalizedUrl);
    setBackendInput(result.normalizedUrl);
    onBackendUrlChanged(result.normalizedUrl);
    setUrlSavedNotice(
      result.normalizedUrl
        ? `Linked to ${result.normalizedUrl}`
        : 'Cleared custom server URL (using current host).'
    );
    void probeBackend(result.normalizedUrl);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore restricted clipboard contexts
    }
  };

  return (
    <div className="space-y-6" data-testid="github-host-view">
      {/* Top Hero / Runtime Summary */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              Upload to GitHub &amp; Run Anywhere
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              This project is pre-configured for one-push <strong>GitHub Pages</strong> hosting so
              you can open ChessLens directly on your laptop, phone (Android or iPhone), or
              Ray-Ban Meta setup with everything working standalone in your browser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenPhoneStandalone}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
              Open Standalone Phone AR
            </button>
            <button
              type="button"
              onClick={onOpenRayBanMeta}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Ray-Ban Meta Options
            </button>
          </div>
        </div>

        {/* Clean Unboxed Status Line */}
        <div
          className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400"
          data-testid="runtime-health-bar"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Runtime mode:
            </span>
            <span
              className={
                health.status === 'connected'
                  ? 'font-medium text-emerald-700 dark:text-emerald-400'
                  : 'font-medium text-amber-700 dark:text-amber-400'
              }
            >
              {health.status === 'checking'
                ? 'Checking server...'
                : health.status === 'connected'
                  ? 'Full-Stack Server Connected'
                  : 'Static Browser Mode (GitHub Pages Ready)'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {health.status === 'connected'
                ? `Vision AI ${health.visionConfigured ? 'Ready' : 'Key Needed'} · Phone Relay & Meta DAT Bridge Active`
                : 'Stockfish, Grandmaster Magnus Coaching, Real Magnus Voice (35 Move Tokens + 19 Clips), Local Board Scan, Standalone Phone AR & Ray-Ban Meta Audio Active'}
            </span>
            {isGitHubPages && (
              <>
                <span aria-hidden="true">·</span>
                <span>Hosted on GitHub Pages</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => void probeBackend(savedBackend)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Recheck
          </button>
        </div>
      </section>

      {/* Two-Column Deployment Options */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Column 1: GitHub Pages (Static Free Hosting) */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Option 1: Host Free on GitHub Pages
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Pre-built /docs + Actions</span>
          </div>

          <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 list-decimal pl-4">
            <li>
              Upload or push this project folder to a new GitHub repository (on{' '}
              <code className="font-mono text-slate-900 dark:text-white">main</code> or{' '}
              <code className="font-mono text-slate-900 dark:text-white">master</code>). The
              ready-to-serve static site is already pre-built inside{' '}
              <code className="font-mono text-slate-900 dark:text-white">/docs</code>.
            </li>
            <li>
              <strong>Fastest (Zero Build Needed):</strong> In your GitHub repo, open{' '}
              <strong>Settings → Pages</strong>, choose <strong>Deploy from a branch</strong>, pick{' '}
              <code className="font-mono text-slate-900 dark:text-white">main</code> and folder{' '}
              <code className="font-mono text-slate-900 dark:text-white">/docs</code>, then click{' '}
              <strong>Save</strong>. Your site goes live in ~30 seconds!
            </li>
            <li>
              <strong>Or Automatic Rebuild:</strong> Set <strong>Source → GitHub Actions</strong> to
              auto-deploy via{' '}
              <code className="font-mono text-slate-900 dark:text-white">.github/workflows/deploy-pages.yml</code>{' '}
              (automatically falls back to <code className="font-mono text-slate-900 dark:text-white">/docs</code>{' '}
              so deployments never fail).
            </li>
            <li>
              Open <code className="font-mono text-slate-900 dark:text-white">https://&lt;username&gt;.github.io/&lt;repo&gt;/</code>{' '}
              directly on your <strong>phone</strong> or laptop — zero login walls, zero USB debugging,
              and every engine, voice, and AR variable works right in the browser.
            </li>
          </ol>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                Push to GitHub
              </span>
              <button
                type="button"
                onClick={() => void handleCopy('git', GITHUB_PUSH_COMMANDS)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              >
                {copiedId === 'git' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedId === 'git' ? 'Copied' : 'Copy commands'}
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto border border-slate-800">
              {GITHUB_PUSH_COMMANDS}
            </pre>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">Works 100% on GitHub Pages</p>
              <p className="mt-1 text-slate-600 dark:text-slate-400">
                Stockfish &amp; Magnus engines, real board-aware Magnus coaching (&ldquo;What&rsquo;s
                Wrong Here?&rdquo; &amp; Q&amp;A), bundled real Magnus voice (35 move tokens + 19
                clips), Quick Move/FEN input, local board photo scan, arrow-key undo/redo, piece
                editor, Magnus vs Stockfish fight, standalone Phone AR Camera, and Ray-Ban Meta
                Bluetooth Audio &amp; POV Capture.
              </p>
            </div>
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">Optional Node server (Option 2)</p>
              <p className="mt-1 text-slate-600 dark:text-slate-400">
                Adds cloud AI board OCR scanning, live Phone-to-Laptop WebSocket relay, and the
                Ray-Ban Meta DAT SDK webhook bridge.
              </p>
            </div>
          </div>
        </section>

        {/* Column 2: Self-Host Locally or Connect GitHub Pages to Your Backend */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] p-5 space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
                <Server className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                Option 2: Run Full-Stack Locally or on Render
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">Home Wi-Fi &amp; Phone Relay</span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400">
              Running the Node server on your laptop (or deploying the same GitHub repo to Render /
              Railway) unlocks live Phone-to-Laptop QR pairing, AI board vision scanning, and the
              Ray-Ban Meta DAT SDK bridge.
            </p>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Run locally on your computer
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy('local', LOCAL_FULLSTACK_COMMANDS)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  {copiedId === 'local' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === 'local' ? 'Copied' : 'Copy commands'}
                </button>
              </div>
              <pre className="p-3 rounded-lg bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto border border-slate-800">
                {LOCAL_FULLSTACK_COMMANDS}
              </pre>
            </div>
          </div>

          {/* Optional Custom Backend URL for GitHub Pages Users */}
          <form
            onSubmit={handleSaveBackend}
            className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5"
            data-testid="custom-backend-form"
          >
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="custom-backend-url"
                className="text-xs font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                Link GitHub Pages to a Live Backend (Optional)
              </label>
              {savedBackend && (
                <button
                  type="button"
                  onClick={() => {
                    saveBackendUrl('');
                    setBackendInput('');
                    setSavedBackend('');
                    setUrlError(null);
                    setUrlSavedNotice('Reset to current host.');
                    onBackendUrlChanged('');
                  }}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              When using ChessLens on GitHub Pages, paste your Render, Railway, or local LAN server
              URL here so AI scanning and Phone/Glasses relay connect automatically.
            </p>
            <div className="flex items-center gap-2">
              <input
                id="custom-backend-url"
                type="text"
                value={backendInput}
                onChange={(e) => {
                  setBackendInput(e.target.value);
                  setUrlError(null);
                }}
                placeholder="https://my-chesslens.onrender.com"
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="submit"
                className="px-3.5 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
              >
                Save &amp; Test
              </button>
            </div>
            {urlError && (
              <p className="text-xs text-rose-600 dark:text-rose-400" role="alert" data-testid="backend-url-error">
                {urlError}
              </p>
            )}
            {urlSavedNotice && !urlError && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400" data-testid="backend-url-saved">
                {urlSavedNotice}
              </p>
            )}
          </form>
        </section>
      </div>
    </div>
  );
};
