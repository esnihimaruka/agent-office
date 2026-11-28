import { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { AgentProfile } from '../types/agent';
import { AgentEmblemIcon, TRANSPORT_LABELS } from './AgentEmblemIcon';

interface AgentsRosterViewProps {
  agents: AgentProfile[];
  hasServerGeminiKey: boolean;
  onAddAgent: () => void;
  onEditAgent: (agent: AgentProfile) => void;
  onToggleActive: (agent: AgentProfile) => Promise<void>;
  onTestAgent: (agentId: string) => Promise<void>;
  onDeleteAgent: (agentId: string) => Promise<void>;
  onSwitchAllToGemini: () => Promise<void>;
}

export function AgentsRosterView({
  agents,
  hasServerGeminiKey,
  onAddAgent,
  onEditAgent,
  onToggleActive,
  onTestAgent,
  onDeleteAgent,
  onSwitchAllToGemini,
}: AgentsRosterViewProps) {
  const [query, setQuery] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [switchingAll, setSwitchingAll] = useState(false);

  const filtered = agents.filter((a) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      a.name.toLowerCase().includes(q) ||
      a.role.toLowerCase().includes(q) ||
      a.personality.toLowerCase().includes(q) ||
      TRANSPORT_LABELS[a.transport].toLowerCase().includes(q)
    );
  });

  const handleTest = async (id: string) => {
    setTestingId(id);
    try {
      await onTestAgent(id);
    } finally {
      setTestingId(null);
    }
  };

  const handleSwitchAll = async () => {
    setSwitchingAll(true);
    try {
      await onSwitchAllToGemini();
    } finally {
      setSwitchingAll(false);
    }
  };

  const hasUnconfiguredSsh = agents.some(
    (a) =>
      (a.transport === 'ssh_tunnel_http' || a.transport === 'ssh_tunnel_mcp' || a.transport === 'ssh_cli') &&
      !a.connection.sshHost,
  );

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">Daftar Agen & Karakter</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Kelola kepribadian, peran, dan jalur koneksi VPS atau API untuk setiap agen di ruang diskusi.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {hasServerGeminiKey && hasUnconfiguredSsh && (
            <button
              type="button"
              onClick={handleSwitchAll}
              disabled={switchingAll}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {switchingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>Simulasikan Semua via Gemini Server</span>
            </button>
          )}
          <button
            type="button"
            onClick={onAddAgent}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Agen</span>
          </button>
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama agen, peran, karakter, atau protokol..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
          {filtered.length} dari {agents.length} agen
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {agents.length === 0
              ? 'Belum ada agen yang terdaftar di ruang komando.'
              : 'Tidak ada agen yang cocok dengan kata kunci pencarian.'}
          </p>
          <button
            type="button"
            onClick={onAddAgent}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Agen Pertama</span>
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {filtered.map((agent) => {
            const targetSummary =
              agent.transport === 'ssh_tunnel_http' || agent.transport === 'ssh_tunnel_mcp'
                ? `${agent.connection.sshHost || 'Host SSH belum diisi'} -> ${
                    agent.connection.remoteHost || '127.0.0.1'
                  }:${agent.connection.remotePort || 8000}`
                : agent.transport === 'http_api' || agent.transport === 'mcp_http'
                  ? agent.connection.endpointUrl || 'URL belum diisi'
                  : agent.transport === 'ssh_cli'
                    ? `${agent.connection.sshHost || 'Host SSH belum diisi'} · ${
                        agent.connection.cliCommand || 'Perintah belum diisi'
                      }`
                    : agent.connection.model || 'gemini-4-hydrogen';

            return (
              <div
                key={agent.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-start gap-4 min-w-0 flex-1">
                  <AgentEmblemIcon emblem={agent.emblem} accent={agent.accentColor} size="lg" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{agent.name}</h2>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-sm text-slate-600 dark:text-slate-300">{agent.role}</span>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          agent.active
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {agent.active ? 'Aktif di ruangan' : 'Dijeda'}
                      </span>
                    </div>

                    <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2">{agent.personality}</p>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {TRANSPORT_LABELS[agent.transport]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono truncate max-w-md">{targetSummary}</span>
                    </div>

                    {agent.lastTest && (
                      <div
                        className={`flex items-center gap-1.5 text-xs pt-1 ${
                          agent.lastTest.ok
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {agent.lastTest.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">
                          {agent.lastTest.detail} ({agent.lastTest.latencyMs} ms)
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleTest(agent.id)}
                    disabled={testingId === agent.id}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {testingId === agent.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Uji Koneksi</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleActive(agent)}
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {agent.active ? 'Jedakan' : 'Aktifkan'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onEditAgent(agent)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Atur</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteAgent(agent.id)}
                    className="p-2 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                    aria-label={`Hapus ${agent.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
