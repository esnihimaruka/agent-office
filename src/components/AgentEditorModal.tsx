import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, ShieldCheck, X, XCircle } from 'lucide-react';
import type {
  AgentAccent,
  AgentEmblem,
  AgentProfile,
  AgentSavePayload,
  AgentTestResult,
  TransportType,
} from '../types/agent';

interface AgentEditorModalProps {
  agent: AgentProfile | null;
  hasServerGeminiKey: boolean;
  onClose: () => void;
  onSave: (payload: AgentSavePayload) => Promise<AgentProfile>;
  onTest: (agentId: string) => Promise<AgentTestResult>;
}

const TRANSPORT_OPTIONS: Array<{ value: TransportType; label: string; hint: string }> = [
  {
    value: 'ssh_tunnel_http',
    label: 'SSH Tunnel -> HTTP API (Rekomendasi #2)',
    hint: 'Menghubungkan agen di 127.0.0.1 VPS lewat terowongan SSH terenkripsi tanpa membuka port publik.',
  },
  {
    value: 'ssh_tunnel_mcp',
    label: 'SSH Tunnel -> MCP Server (Rekomendasi #2)',
    hint: 'Memanggil MCP Server lokal di VPS melalui terowongan SSH dengan protokol JSON-RPC.',
  },
  {
    value: 'http_api',
    label: 'HTTP / OpenAI-Compatible API Langsung',
    hint: 'Untuk endpoint HTTPS publik, Tailscale IP, atau layanan API eksternal dengan Bearer Token.',
  },
  {
    value: 'mcp_http',
    label: 'MCP Server Langsung (HTTP / HTTPS)',
    hint: 'Terhubung langsung ke endpoint MCP publik atau Tailscale IP menggunakan Bearer Token.',
  },
  {
    value: 'ssh_cli',
    label: 'SSH CLI Bridge (Fallback Terminal)',
    hint: 'Menjalankan perintah CLI di VPS dan mengirim konteks percakapan via stdin secara aman.',
  },
  {
    value: 'gemini_server',
    label: 'Gemini Server (Bawaan Workspace)',
    hint: 'Menggunakan GEMINI_API_KEY di server untuk simulasi karakter atau agen pendukung instan.',
  },
];

const ACCENTS: Array<{ value: AgentAccent; label: string }> = [
  { value: 'indigo', label: 'Indigo' },
  { value: 'amber', label: 'Amber' },
  { value: 'emerald', label: 'Emerald' },
  { value: 'sky', label: 'Sky' },
  { value: 'rose', label: 'Rose' },
  { value: 'slate', label: 'Slate' },
];

const EMBLEMS: Array<{ value: AgentEmblem; label: string }> = [
  { value: 'hermes', label: 'Hermes (Prisma)' },
  { value: 'muse', label: 'Muse (Kreatif)' },
  { value: 'openclaw', label: 'OpenClaw (Terminal)' },
  { value: 'custom', label: 'Kustom (Modul)' },
];

export function AgentEditorModal({
  agent,
  hasServerGeminiKey,
  onClose,
  onSave,
  onTest,
}: AgentEditorModalProps) {
  const isEditing = Boolean(agent);

  const [name, setName] = useState(agent?.name || '');
  const [role, setRole] = useState(agent?.role || '');
  const [personality, setPersonality] = useState(agent?.personality || '');
  const [systemPrompt, setSystemPrompt] = useState(agent?.systemPrompt || '');
  const [emblem, setEmblem] = useState<AgentEmblem>(agent?.emblem || 'custom');
  const [accentColor, setAccentColor] = useState<AgentAccent>(agent?.accentColor || 'indigo');
  const [transport, setTransport] = useState<TransportType>(agent?.transport || 'ssh_tunnel_http');

  const [endpointUrl, setEndpointUrl] = useState(agent?.connection.endpointUrl || '');
  const [apiPath, setApiPath] = useState(
    agent?.connection.apiPath || (agent?.transport === 'ssh_tunnel_mcp' ? '/mcp' : '/v1/chat/completions'),
  );
  const [model, setModel] = useState(agent?.connection.model || '');
  const [mcpToolName, setMcpToolName] = useState(agent?.connection.mcpToolName || 'chat');
  const [sshHost, setSshHost] = useState(agent?.connection.sshHost || '');
  const [sshPort, setSshPort] = useState(String(agent?.connection.sshPort || 22));
  const [sshUser, setSshUser] = useState(agent?.connection.sshUser || 'root');
  const [remoteHost, setRemoteHost] = useState(agent?.connection.remoteHost || '127.0.0.1');
  const [remotePort, setRemotePort] = useState(String(agent?.connection.remotePort || 8000));
  const [cliCommand, setCliCommand] = useState(agent?.connection.cliCommand || '');

  // Secret inputs (write-only)
  const [apiKey, setApiKey] = useState('');
  const [sshPassword, setSshPassword] = useState('');
  const [sshPrivateKey, setSshPrivateKey] = useState('');

  const [hasApiKey, setHasApiKey] = useState(Boolean(agent?.connection.hasApiKey));
  const [hasSshPassword, setHasSshPassword] = useState(Boolean(agent?.connection.hasSshPassword));
  const [hasSshPrivateKey, setHasSshPrivateKey] = useState(Boolean(agent?.connection.hasSshPrivateKey));

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<AgentTestResult | null>(agent?.lastTest || null);

  const usesSsh = transport === 'ssh_tunnel_http' || transport === 'ssh_tunnel_mcp' || transport === 'ssh_cli';
  const usesTunnelPort = transport === 'ssh_tunnel_http' || transport === 'ssh_tunnel_mcp';
  const usesDirectUrl = transport === 'http_api' || transport === 'mcp_http';
  const usesMcp = transport === 'ssh_tunnel_mcp' || transport === 'mcp_http';

  const buildPayload = (): AgentSavePayload => ({
    id: agent?.id || `agent-${Date.now()}`,
    name: name.trim(),
    role: role.trim() || 'Asisten Spesialis',
    personality: personality.trim() || 'Fokus, kooperatif, dan terstruktur.',
    systemPrompt: systemPrompt.trim(),
    emblem,
    accentColor,
    active: agent?.active ?? true,
    order: agent?.order ?? 99,
    transport,
    connection: {
      endpointUrl: endpointUrl.trim(),
      apiPath: apiPath.trim(),
      model: model.trim() || (transport === 'gemini_server' ? 'gemini-4-hydrogen' : ''),
      mcpToolName: mcpToolName.trim(),
      sshHost: sshHost.trim(),
      sshPort: Number(sshPort) || 22,
      sshUser: sshUser.trim() || 'root',
      remoteHost: remoteHost.trim() || '127.0.0.1',
      remotePort: Number(remotePort) || 8000,
      cliCommand: cliCommand.trim(),
      hasApiKey,
      hasSshPassword,
      hasSshPrivateKey,
    },
    credentials: {
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      ...(sshPassword ? { sshPassword } : {}),
      ...(sshPrivateKey.trim() ? { sshPrivateKey: sshPrivateKey.trim() } : {}),
    },
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Nama agen wajib diisi.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave(buildPayload());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi agen.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndTest = async () => {
    if (!name.trim()) {
      setError('Nama agen wajib diisi sebelum menguji koneksi.');
      return;
    }
    setError(null);
    setTesting(true);
    try {
      const saved = await onSave(buildPayload());
      const res = await onTest(saved.id);
      setTestResult(res);
      setHasApiKey(Boolean(saved.connection.hasApiKey));
      setHasSshPassword(Boolean(saved.connection.hasSshPassword));
      setHasSshPrivateKey(Boolean(saved.connection.hasSshPrivateKey));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menguji koneksi agen.');
    } finally {
      setTesting(false);
    }
  };

  const activeTransportHint = TRANSPORT_OPTIONS.find((t) => t.value === transport)?.hint || '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="agent-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 id="agent-modal-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {isEditing ? `Atur Agen: ${agent?.name}` : 'Tambah Agen Baru'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Atur karakter kepribadian dan jalur koneksi server atau VPS
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {error && (
            <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200 text-sm">
              {error}
            </div>
          )}

          {/* Bagian 1: Identitas & Karakter */}
          <section className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-2">
              1. Identitas & Karakter Agen
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nama Agen
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Hermes, Muse, OpenClaw"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Peran / Jabatan
                </label>
                <input
                  type="text"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="Contoh: Riset & Strategi"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Ikon Karakter
                </label>
                <select
                  value={emblem}
                  onChange={(e) => setEmblem(e.target.value as AgentEmblem)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {EMBLEMS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Warna Identitas
                </label>
                <select
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value as AgentAccent)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {ACCENTS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Sifat & Gaya Bicara
              </label>
              <input
                type="text"
                value={personality}
                onChange={(e) => setPersonality(e.target.value)}
                placeholder="Contoh: Tajam, analitis, suka memberi data pembanding, bicara singkat."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                System Prompt / Instruksi Tetap
              </label>
              <textarea
                rows={3}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                placeholder="Tuliskan batasan wewenang, keahlian, dan cara agen ini berinteraksi dengan agen lain maupun Bos."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </section>

          {/* Bagian 2: Jalur Koneksi */}
          <section className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-2">
              2. Jalur Koneksi & Protokol
            </h3>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Metode Koneksi
              </label>
              <select
                value={transport}
                onChange={(e) => {
                  const next = e.target.value as TransportType;
                  setTransport(next);
                  if (next === 'ssh_tunnel_mcp' && (!apiPath || apiPath === '/v1/chat/completions')) {
                    setApiPath('/mcp');
                  } else if (next === 'ssh_tunnel_http' && (!apiPath || apiPath === '/mcp')) {
                    setApiPath('/v1/chat/completions');
                  }
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {TRANSPORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">{activeTransportHint}</p>
            </div>

            {transport === 'gemini_server' && (
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3">
                <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Mode ini berjalan otomatis di sisi server menggunakan{' '}
                    <code className="font-mono">GEMINI_API_KEY</code> dari panel <strong>Settings &gt; Secrets</strong>.{' '}
                    {hasServerGeminiKey
                      ? 'Kunci server terdeteksi siap dipakai.'
                      : 'Saat ini GEMINI_API_KEY belum terpasang di Secrets.'}
                  </span>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Model Gemini Server
                  </label>
                  <select
                    value={model || 'gemini-4-hydrogen'}
                    onChange={(e) => setModel(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono"
                  >
                    <option value="gemini-4-hydrogen">gemini-4-hydrogen (Cepat & Seimbang)</option>
                    <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Latensi Minimal)</option>
                  </select>
                </div>
              </div>
            )}

            {usesSsh && (
              <div className="space-y-4 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      IP / Hostname VPS SSH
                    </label>
                    <input
                      type="text"
                      value={sshHost}
                      onChange={(e) => setSshHost(e.target.value)}
                      placeholder="Contoh: 103.120.45.88 atau vps.domain.com"
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Port SSH
                    </label>
                    <input
                      type="number"
                      value={sshPort}
                      onChange={(e) => setSshPort(e.target.value)}
                      placeholder="22"
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Username SSH
                    </label>
                    <input
                      type="text"
                      value={sshUser}
                      onChange={(e) => setSshUser(e.target.value)}
                      placeholder="root atau ubuntu"
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Password SSH (Opsional jika pakai Key)
                      </label>
                      {hasSshPassword && (
                        <button
                          type="button"
                          onClick={() => setHasSshPassword(false)}
                          className="text-[11px] text-rose-600 hover:underline"
                        >
                          Hapus tersimpan
                        </button>
                      )}
                    </div>
                    <input
                      type="password"
                      value={sshPassword}
                      onChange={(e) => setSshPassword(e.target.value)}
                      placeholder={hasSshPassword ? '•••••••• (tersimpan di server)' : 'Password SSH'}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Private Key SSH (PEM / OpenSSH — disarankan)
                    </label>
                    {hasSshPrivateKey && (
                      <button
                        type="button"
                        onClick={() => setHasSshPrivateKey(false)}
                        className="text-[11px] text-rose-600 hover:underline"
                      >
                        Hapus key tersimpan
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={sshPrivateKey}
                    onChange={(e) => setSshPrivateKey(e.target.value)}
                    placeholder={
                      hasSshPrivateKey
                        ? 'Private key sudah tersimpan di memori server. Kosongkan jika tidak ingin mengubah.'
                        : '-----BEGIN OPENSSH PRIVATE KEY-----\n...'
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                {usesTunnelPort && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Host Lokal di VPS
                      </label>
                      <input
                        type="text"
                        value={remoteHost}
                        onChange={(e) => setRemoteHost(e.target.value)}
                        placeholder="127.0.0.1"
                        className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Port Layanan di VPS
                      </label>
                      <input
                        type="number"
                        value={remotePort}
                        onChange={(e) => setRemotePort(e.target.value)}
                        placeholder="8000"
                        className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Path Endpoint
                      </label>
                      <input
                        type="text"
                        value={apiPath}
                        onChange={(e) => setApiPath(e.target.value)}
                        placeholder={transport === 'ssh_tunnel_mcp' ? '/mcp' : '/v1/chat/completions'}
                        className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                )}

                {transport === 'ssh_cli' && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Perintah CLI di VPS (menerima JSON via stdin)
                    </label>
                    <input
                      type="text"
                      value={cliCommand}
                      onChange={(e) => setCliCommand(e.target.value)}
                      placeholder="Contoh: python3 /opt/hermes/stdin_bridge.py"
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}
              </div>
            )}

            {usesDirectUrl && (
              <div className="space-y-3 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    URL Endpoint Lengkap (HTTPS atau Tailscale IP)
                  </label>
                  <input
                    type="url"
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder={
                      transport === 'mcp_http'
                        ? 'https://vps-anda.example.com/mcp'
                        : 'https://vps-anda.example.com/v1/chat/completions'
                    }
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}

            {transport !== 'gemini_server' && transport !== 'ssh_cli' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {usesMcp ? 'Nama Tool MCP' : 'Nama Model / ID Agen'}
                  </label>
                  <input
                    type="text"
                    value={usesMcp ? mcpToolName : model}
                    onChange={(e) => (usesMcp ? setMcpToolName(e.target.value) : setModel(e.target.value))}
                    placeholder={usesMcp ? 'chat' : 'hermes-vps atau gpt-4o-mini'}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      API Key / Bearer Token Endpoint (Opsional)
                    </label>
                    {hasApiKey && (
                      <button
                        type="button"
                        onClick={() => setHasApiKey(false)}
                        className="text-[11px] text-rose-600 hover:underline"
                      >
                        Hapus token
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={hasApiKey ? '•••••••• (tersimpan di server)' : 'Bearer token untuk endpoint VPS'}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}
          </section>

          {testResult && (
            <div
              className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <div className="font-medium">
                  {testResult.ok ? 'Koneksi Berhasil' : 'Koneksi Gagal'} ·{' '}
                  <span className="font-mono">{testResult.latencyMs} ms</span>
                </div>
                <div>{testResult.detail}</div>
                {testResult.tools && testResult.tools.length > 0 && (
                  <div className="font-mono text-[11px] opacity-90">
                    MCP Tools: {testResult.tools.join(', ')}
                  </div>
                )}
              </div>
            </div>
          )}
        </form>

        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
          <button
            type="button"
            onClick={handleSaveAndTest}
            disabled={testing || saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {testing && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Simpan & Uji Koneksi</span>
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving || testing}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Simpan Agen</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
