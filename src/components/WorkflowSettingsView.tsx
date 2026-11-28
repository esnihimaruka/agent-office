import { ArrowDown, ArrowUp, Download } from 'lucide-react';
import type { AgentProfile, ChatMessage, OrchestrationMode, OrchestrationSettings } from '../types/agent';
import { AgentEmblemIcon, TRANSPORT_SHORT } from './AgentEmblemIcon';

interface WorkflowSettingsViewProps {
  agents: AgentProfile[];
  settings: OrchestrationSettings;
  messages: ChatMessage[];
  onChangeSettings: (next: OrchestrationSettings) => void;
  onMoveAgent: (agentId: string, direction: 'up' | 'down') => Promise<void>;
}

export function WorkflowSettingsView({
  agents,
  settings,
  messages,
  onChangeSettings,
  onMoveAgent,
}: WorkflowSettingsViewProps) {
  const handleExportMarkdown = () => {
    const lines = [
      '# Transkrip Kamar Komando',
      `Diekspor: ${new Date().toLocaleString('id-ID')}`,
      '',
      ...messages.map((m) => {
        const prefix =
          m.senderType === 'boss'
            ? m.kind === 'directive'
              ? '**BOS (ARAHAN PRIORITAS)**'
              : '**BOS**'
            : `**${m.senderName}** (${m.senderRole || 'Agen'})`;
        return `### ${prefix} · ${new Date(m.createdAt).toLocaleTimeString('id-ID')}\n\n${m.content}\n`;
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transkrip-kamar-komando-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify({ settings, messages }, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sesi-kamar-komando-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">Alur Diskusi &amp; Ekspor</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Atur urutan giliran bicara agen, kedalaman konteks riwayat, dan ekspor hasil diskusi tim.
        </p>
      </div>

      {/* Orchestration settings */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-3">
          Mekanisme Giliran Bicara
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(
            [
              {
                id: 'manual',
                label: 'Manual (@Mention)',
                desc: 'Hanya agen yang Anda panggil langsung yang menjawab.',
              },
              {
                id: 'round_robin',
                label: 'Bergiliran (Round-Robin)',
                desc: 'Agen aktif menjawab secara berurutan dan saling menanggapi.',
              },
              {
                id: 'auto',
                label: 'Dispatcher Otomatis',
                desc: 'Memilih agen paling relevan berikutnya sesuai konteks dan @mention.',
              },
            ] as Array<{ id: OrchestrationMode; label: string; desc: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => onChangeSettings({ ...settings, mode: mode.id })}
              className={`p-4 rounded-lg border text-left transition-colors ${
                settings.mode === mode.id
                  ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
              }`}
            >
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{mode.label}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{mode.desc}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Batas Putaran Otomatis per Arahan Bos ({settings.maxAutoTurns} giliran)
            </label>
            <input
              type="range"
              min={1}
              max={6}
              value={settings.maxAutoTurns}
              onChange={(e) => onChangeSettings({ ...settings, maxAutoTurns: Number(e.target.value) })}
              className="w-full accent-indigo-600"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Mencegah agen berdebat tanpa henti sebelum Anda memberi arahan lanjutan.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Jendela Riwayat Konteks ({settings.historyWindow} pesan terakhir)
            </label>
            <input
              type="range"
              min={6}
              max={40}
              step={2}
              value={settings.historyWindow}
              onChange={(e) => onChangeSettings({ ...settings, historyWindow: Number(e.target.value) })}
              className="w-full accent-indigo-600"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Jumlah pesan terbaru yang dikirim ke setiap agen saat gilirannya tiba.
            </p>
          </div>
        </div>

        <label className="flex items-start gap-3 pt-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.includeRoomRoster}
            onChange={(e) => onChangeSettings({ ...settings, includeRoomRoster: e.target.checked })}
            className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Sertakan Daftar Rekan Agen dalam System Prompt
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Setiap agen mengetahui siapa saja rekan tim yang sedang aktif di ruangan sehingga bisa saling menyebut
              atau menanggapi secara kontekstual.
            </div>
          </div>
        </label>
      </div>

      {/* Turn Order */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Urutan Prioritas Giliran Agen</h2>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {agents.map((agent, idx) => (
            <div key={agent.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono text-xs text-slate-400 w-5">{String(idx + 1).padStart(2, '0')}</span>
                <AgentEmblemIcon emblem={agent.emblem} accent={agent.accentColor} size="sm" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{agent.name}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {agent.role} · {TRANSPORT_SHORT[agent.transport]}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onMoveAgent(agent.id, 'up')}
                  disabled={idx === 0}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 transition-colors"
                  aria-label={`Naikkan urutan ${agent.name}`}
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onMoveAgent(agent.id, 'down')}
                  disabled={idx === agents.length - 1}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 transition-colors"
                  aria-label={`Turunkan urutan ${agent.name}`}
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Export */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Ekspor Transkrip Diskusi</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Saat ini terdapat <span className="font-mono">{messages.length}</span> pesan di sesi berjalan.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleExportMarkdown}
            disabled={messages.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Unduh Markdown</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={messages.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Unduh JSON</span>
          </button>
        </div>
      </div>
    </div>
  );
}
