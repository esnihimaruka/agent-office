import { useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Copy, Loader2, Shield, Terminal, XCircle } from 'lucide-react';
import type { AgentTestResult } from '../types/agent';

const FASTAPI_BRIDGE_CODE = `from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel
import subprocess, json, os

app = FastAPI()
TOKEN = os.environ.get("BRIDGE_TOKEN", "")

class ChatReq(BaseModel):
    prompt: str
    system_prompt: str = ""
    agent_name: str = "Hermes"

@app.get("/v1/models")
def health():
    return {"data": [{"id": "hermes-vps"}]}

@app.post("/v1/chat/completions")
def chat(req: ChatReq, authorization: str | None = Header(default=None)):
    if TOKEN and authorization != f"Bearer {TOKEN}":
        raise HTTPException(status_code=401, detail="Unauthorized")
    # Ganti perintah di bawah dengan pemanggilan CLI Hermes / Muse Anda
    full_prompt = f"{req.system_prompt}\\n\\n{req.prompt}".strip()
    proc = subprocess.run(
        ["hermes", "ask"],
        input=full_prompt,
        text=True,
        capture_output=True,
        timeout=25,
    )
    return {"reply": proc.stdout.strip() or proc.stderr.strip()}

# Jalankan terikat khusus di localhost VPS (aman di balik SSH Tunnel):
# uvicorn vps_bridge:app --host 127.0.0.1 --port 8000`;

const MCP_BRIDGE_CODE = `import http from "node:http";
import { execFile } from "node:child_process";

const PORT = 8080;
const TOKEN = process.env.BRIDGE_TOKEN || "";

http.createServer((req, res) => {
  if (TOKEN && req.headers.authorization !== \`Bearer \${TOKEN}\`) {
    res.writeHead(401).end("Unauthorized");
    return;
  }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const rpc = JSON.parse(body || "{}");
    if (rpc.method === "initialize") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { protocolVersion: "2024-11-05" } }));
      return;
    }
    if (rpc.method === "tools/list") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { tools: [{ name: "chat" }] } }));
      return;
    }
    if (rpc.method === "tools/call") {
      const prompt = rpc.params?.arguments?.prompt || "";
      execFile("muse-cli", ["--stdin"], (err, stdout, stderr) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: { content: [{ type: "text", text: (stdout || stderr || err?.message || "").trim() }] }
        }));
      }).stdin?.end(prompt);
    }
  });
}).listen(PORT, "127.0.0.1");`;

function CopySnippet({ title, subtitle, code }: { title: string; subtitle: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Tersalin' : 'Salin Kode'}</span>
        </button>
      </div>
      <pre className="p-4 bg-slate-950 text-slate-100 text-xs font-mono leading-relaxed overflow-x-auto">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function VpsTunnelView() {
  const [sshHost, setSshHost] = useState('');
  const [sshPort, setSshPort] = useState('22');
  const [sshUser, setSshUser] = useState('root');
  const [sshPassword, setSshPassword] = useState('');
  const [sshPrivateKey, setSshPrivateKey] = useState('');
  const [remoteHost, setRemoteHost] = useState('127.0.0.1');
  const [remotePort, setRemotePort] = useState('8000');
  const [probePath, setProbePath] = useState('/v1/models');

  const [probing, setProbing] = useState(false);
  const [result, setResult] = useState<AgentTestResult | null>(null);

  const handleProbe = async (e: FormEvent) => {
    e.preventDefault();
    setProbing(true);
    setResult(null);
    try {
      const res = await fetch('/api/tunnel/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sshHost,
          sshPort: Number(sshPort) || 22,
          sshUser,
          sshPassword: sshPassword || undefined,
          sshPrivateKey: sshPrivateKey.trim() || undefined,
          remoteHost: remoteHost.trim() || '127.0.0.1',
          remotePort: Number(remotePort) || 8000,
          probePath: probePath.trim() || '/',
        }),
      });
      const data = (await res.json()) as { result?: AgentTestResult; error?: string };
      if (data.result) {
        setResult(data.result);
      } else {
        setResult({
          ok: false,
          latencyMs: 0,
          detail: data.error || 'Gagal menguji SSH Tunnel.',
          testedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      setResult({
        ok: false,
        latencyMs: 0,
        detail: err instanceof Error ? err.message : 'Gagal terhubung ke backend.',
        testedAt: new Date().toISOString(),
      });
    } finally {
      setProbing(false);
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
          Koneksi VPS via SSH Tunnel
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Arsitektur Pilihan #2: layanan HTTP API atau MCP Server Hermes &amp; Muse tetap berjalan tertutup di{' '}
          <code className="font-mono">127.0.0.1</code> VPS, lalu dihubungkan secara terenkripsi lewat SSH Tunnel.
        </p>
      </div>

      {/* Live Tunnel Probe */}
      <form
        onSubmit={handleProbe}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800 pb-3">
          <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Penguji SSH Tunnel &amp; Port Lokal VPS
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              IP / Hostname VPS
            </label>
            <input
              type="text"
              value={sshHost}
              onChange={(e) => setSshHost(e.target.value)}
              placeholder="Contoh: 103.120.45.88"
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Port SSH</label>
            <input
              type="number"
              value={sshPort}
              onChange={(e) => setSshPort(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Username SSH</label>
            <input
              type="text"
              value={sshUser}
              onChange={(e) => setSshUser(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Password SSH (opsional jika pakai Private Key)
            </label>
            <input
              type="password"
              value={sshPassword}
              onChange={(e) => setSshPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Private Key SSH (OpenSSH / PEM)
          </label>
          <textarea
            rows={3}
            value={sshPrivateKey}
            onChange={(e) => setSshPrivateKey(e.target.value)}
            placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
            className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Host Lokal di VPS
            </label>
            <input
              type="text"
              value={remoteHost}
              onChange={(e) => setRemoteHost(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Port Agen (mis. 8000 / 8080)
            </label>
            <input
              type="number"
              value={remotePort}
              onChange={(e) => setRemotePort(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Path Probe HTTP
            </label>
            <input
              type="text"
              value={probePath}
              onChange={(e) => setProbePath(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Kredensial pengujian tidak disimpan di browser dan hanya dipakai langsung oleh server backend.
          </p>
          <button
            type="submit"
            disabled={probing}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {probing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Terminal className="w-4 h-4" />}
            <span>Uji Tunnel Sekarang</span>
          </button>
        </div>

        {result && (
          <div
            className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
              result.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
            }`}
          >
            {result.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="font-medium">
                {result.ok ? 'Tunnel Aktif' : 'Tunnel Gagal'} ·{' '}
                <span className="font-mono">{result.latencyMs} ms</span>
              </div>
              <div className="mt-0.5">{result.detail}</div>
            </div>
          </div>
        )}
      </form>

      {/* Wrapper templates for VPS */}
      <div className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Template Bridge Lokal di VPS (127.0.0.1)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Jika Hermes atau Muse di VPS Anda masih berupa perintah CLI, pasang salah satu bridge di bawah ini agar
            terikat khusus di <code className="font-mono">127.0.0.1</code> tanpa perlu membuka firewall publik.
          </p>
        </div>

        <CopySnippet
          title="1. Bridge HTTP API Lokal (Python FastAPI — Port 8000)"
          subtitle="Cocok untuk metode koneksi SSH Tunnel -> HTTP API"
          code={FASTAPI_BRIDGE_CODE}
        />

        <CopySnippet
          title="2. Bridge MCP Server Lokal (Node.js — Port 8080)"
          subtitle="Cocok untuk metode koneksi SSH Tunnel -> MCP Server"
          code={MCP_BRIDGE_CODE}
        />
      </div>
    </div>
  );
}
