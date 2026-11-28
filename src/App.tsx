import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eraser,
  FileText,
  Loader2,
  Menu,
  Moon,
  Pause,
  Play,
  Plus,
  Send,
  Settings2,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { AgentEditorModal } from './components/AgentEditorModal';
import { AgentEmblemIcon, TRANSPORT_SHORT } from './components/AgentEmblemIcon';
import { AgentsRosterView } from './components/AgentsRosterView';
import { SafeMessageBody } from './components/SafeMessageBody';
import { VpsTunnelView } from './components/VpsTunnelView';
import { WorkflowSettingsView } from './components/WorkflowSettingsView';
import type {
  AgentProfile,
  AgentSavePayload,
  AgentTestResult,
  ChatMessage,
  MessageKind,
  OrchestrationMode,
  OrchestrationSettings,
} from './types/agent';

type NavTab = 'room' | 'agents' | 'vps' | 'workflow';

const INITIAL_SETTINGS: OrchestrationSettings = {
  mode: 'round_robin',
  maxAutoTurns: 3,
  historyWindow: 20,
  includeRoomRoster: true,
};

const QUICK_DIRECTIVES = [
  'Bahas rencana peluncuran fitur baru. Hermes analisis risiko, Muse buat konsep utama, OpenClaw susun langkah eksekusi.',
  'Review keamanan koneksi VPS dengan pola SSH Tunnel ke 127.0.0.1. Berikan kritik dan saran masing-masing.',
  'Kita butuh otomasi laporan harian dari server. Bagi tugas di antara kalian bertiga secara efisien.',
];

function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

function parseMentions(text: string, agents: AgentProfile[]): AgentProfile[] {
  const lower = text.toLowerCase();
  if (lower.includes('@semua') || lower.includes('@all')) {
    return agents.filter((a) => a.active);
  }
  return agents.filter((a) => a.active && lower.includes(`@${a.name.toLowerCase()}`));
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('room');
  const [darkMode, setDarkMode] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [hasServerGeminiKey, setHasServerGeminiKey] = useState(false);
  const [loadingAgents, setLoadingAgents] = useState(true);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [settings, setSettings] = useState<OrchestrationSettings>(INITIAL_SETTINGS);

  const [composerText, setComposerText] = useState('');
  const [messageKind, setMessageKind] = useState<MessageKind>('discussion');
  const [selectedTargets, setSelectedTargets] = useState<string[]>([]);

  const [isRunning, setIsRunning] = useState(false);
  const [speakingAgent, setSpeakingAgent] = useState<AgentProfile | null>(null);
  const [summarizing, setSummarizing] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<AgentProfile | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const fetchAgents = useCallback(async () => {
    setLoadingAgents(true);
    try {
      const res = await fetch('/api/agents');
      const data = (await res.json()) as { agents: AgentProfile[]; hasServerGeminiKey?: boolean };
      setAgents(data.agents || []);
      setHasServerGeminiKey(Boolean(data.hasServerGeminiKey));
    } catch {
      setToastError('Gagal memuat daftar agen dari server.');
    } finally {
      setLoadingAgents(false);
    }
  }, []);

  useEffect(() => {
    void fetchAgents();
  }, [fetchAgents]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, speakingAgent]);

  const activeAgents = useMemo(() => agents.filter((a) => a.active), [agents]);

  const needsSetupWarning = useMemo(() => {
    if (activeAgents.length === 0) return false;
    return activeAgents.every(
      (a) =>
        (a.transport === 'ssh_tunnel_http' || a.transport === 'ssh_tunnel_mcp' || a.transport === 'ssh_cli') &&
        !a.connection.sshHost,
    );
  }, [activeAgents]);

  const handleSaveAgent = async (payload: AgentSavePayload): Promise<AgentProfile> => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { agent?: AgentProfile; error?: string };
    if (!res.ok || !data.agent) {
      throw new Error(data.error || 'Gagal menyimpan agen.');
    }
    await fetchAgents();
    return data.agent;
  };

  const handleTestAgent = async (agentId: string): Promise<AgentTestResult> => {
    const res = await fetch(`/api/agents/${encodeURIComponent(agentId)}/test`, {
      method: 'POST',
    });
    const data = (await res.json()) as { result?: AgentTestResult; error?: string };
    if (!res.ok || !data.result) {
      throw new Error(data.error || 'Gagal menguji koneksi agen.');
    }
    await fetchAgents();
    return data.result;
  };

  const handleDeleteAgent = async (agentId: string) => {
    const res = await fetch(`/api/agents/${encodeURIComponent(agentId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      setToastError('Gagal menghapus agen.');
      return;
    }
    await fetchAgents();
  };

  const handleToggleActive = async (agent: AgentProfile) => {
    await handleSaveAgent({
      ...agent,
      active: !agent.active,
    });
  };

  const handleMoveAgent = async (agentId: string, direction: 'up' | 'down') => {
    const idx = agents.findIndex((a) => a.id === agentId);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= agents.length) return;

    const current = agents[idx];
    const target = agents[swapIdx];
    await Promise.all([
      handleSaveAgent({ ...current, order: target.order }),
      handleSaveAgent({ ...target, order: current.order }),
    ]);
  };

  const handleSwitchAllToGemini = async () => {
    for (const agent of agents) {
      await handleSaveAgent({
        ...agent,
        transport: 'gemini_server',
        connection: {
          ...agent.connection,
          model: 'gemini-4-hydrogen',
        },
      });
    }
  };

  const handleStopOrchestration = () => {
    stopRequestedRef.current = true;
    abortRef.current?.abort();
    setIsRunning(false);
    setSpeakingAgent(null);
  };

  const runAgentSequence = async (
    initialTranscript: ChatMessage[],
    explicitTargets: AgentProfile[],
    overrideTurns?: number,
  ) => {
    if (activeAgents.length === 0) {
      setToastError('Aktifkan minimal satu agen di sidebar untuk memulai diskusi.');
      return;
    }

    stopRequestedRef.current = false;
    setIsRunning(true);
    setToastError(null);

    let transcript = [...initialTranscript];
    let lastSpeakerId: string | undefined;

    try {
      let queue: AgentProfile[] = [];

      if (explicitTargets.length > 0) {
        queue = explicitTargets;
      } else if (settings.mode === 'manual') {
        queue = [activeAgents[0]];
      } else if (settings.mode === 'round_robin') {
        const turns = overrideTurns ?? Math.min(settings.maxAutoTurns, activeAgents.length * 2);
        for (let i = 0; i < turns; i++) {
          queue.push(activeAgents[i % activeAgents.length]);
        }
      }

      if (settings.mode === 'auto' && explicitTargets.length === 0) {
        const turns = overrideTurns ?? settings.maxAutoTurns;
        for (let i = 0; i < turns; i++) {
          if (stopRequestedRef.current) break;

          const routeController = new AbortController();
          abortRef.current = routeController;
          const routeRes = await fetch('/api/orchestrate/route', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: transcript, lastSpeakerId }),
            signal: routeController.signal,
          });
          const routeData = (await routeRes.json()) as { nextAgentId?: string | null };
          const nextAgent = activeAgents.find((a) => a.id === routeData.nextAgentId) || activeAgents[0];
          if (!nextAgent) break;

          setSpeakingAgent(nextAgent);
          const turnController = new AbortController();
          abortRef.current = turnController;

          const turnRes = await fetch('/api/orchestrate/turn', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              agentId: nextAgent.id,
              messages: transcript,
              settings,
            }),
            signal: turnController.signal,
          });

          const turnData = (await turnRes.json()) as { message?: ChatMessage; error?: string };
          if (!turnRes.ok || !turnData.message) {
            const errMsg: ChatMessage = {
              id: `err-${Date.now()}`,
              senderType: 'system',
              senderId: nextAgent.id,
              senderName: nextAgent.name,
              senderRole: nextAgent.role,
              content: turnData.error || `Gagal menghubungi ${nextAgent.name}.`,
              kind: 'error',
              createdAt: new Date().toISOString(),
            };
            transcript = [...transcript, errMsg];
            setMessages(transcript);
          } else {
            transcript = [...transcript, turnData.message];
            setMessages(transcript);
          }
          lastSpeakerId = nextAgent.id;
        }
      } else {
        for (const nextAgent of queue) {
          if (stopRequestedRef.current) break;
          setSpeakingAgent(nextAgent);

          const controller = new AbortController();
          abortRef.current = controller;

          const turnRes = await fetch('/api/orchestrate/turn', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              agentId: nextAgent.id,
              messages: transcript,
              settings,
            }),
            signal: controller.signal,
          });

          const turnData = (await turnRes.json()) as { message?: ChatMessage; error?: string };
          if (!turnRes.ok || !turnData.message) {
            const errMsg: ChatMessage = {
              id: `err-${Date.now()}`,
              senderType: 'system',
              senderId: nextAgent.id,
              senderName: nextAgent.name,
              senderRole: nextAgent.role,
              content: turnData.error || `Gagal menghubungi ${nextAgent.name}.`,
              kind: 'error',
              createdAt: new Date().toISOString(),
            };
            transcript = [...transcript, errMsg];
            setMessages(transcript);
          } else {
            transcript = [...transcript, turnData.message];
            setMessages(transcript);
          }
        }
      }
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setToastError(err instanceof Error ? err.message : 'Terjadi gangguan saat menjalankan orkestrasi.');
      }
    } finally {
      setIsRunning(false);
      setSpeakingAgent(null);
      abortRef.current = null;
    }
  };

  const handleSendBossMessage = async () => {
    const text = composerText.trim();
    if (!text || isRunning) return;

    const mentionedAgents = parseMentions(text, agents);
    const buttonTargets = activeAgents.filter((a) => selectedTargets.includes(a.id));
    const explicitTargets =
      mentionedAgents.length > 0 ? mentionedAgents : buttonTargets.length > 0 ? buttonTargets : [];

    const bossMsg: ChatMessage = {
      id: `boss-${Date.now()}`,
      senderType: 'boss',
      senderId: 'boss',
      senderName: 'Bos (Anda)',
      content: text,
      kind: messageKind,
      mentions: explicitTargets.map((a) => a.name),
      createdAt: new Date().toISOString(),
    };

    const nextTranscript = [...messages, bossMsg];
    setMessages(nextTranscript);
    setComposerText('');
    setSelectedTargets([]);

    await runAgentSequence(nextTranscript, explicitTargets);
  };

  const handleContinueOneRound = async () => {
    if (isRunning || messages.length === 0 || activeAgents.length === 0) return;
    await runAgentSequence(messages, [], activeAgents.length);
  };

  const handleSummarize = async () => {
    if (summarizing || messages.length === 0) return;
    setSummarizing(true);
    setToastError(null);
    try {
      const res = await fetch('/api/orchestrate/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages }),
      });
      const data = (await res.json()) as { summary?: string; error?: string };
      if (!res.ok || !data.summary) {
        throw new Error(data.error || 'Gagal merangkum diskusi.');
      }
      const summaryMsg: ChatMessage = {
        id: `sum-${Date.now()}`,
        senderType: 'system',
        senderId: 'summarizer',
        senderName: 'Ringkasan Eksekutif',
        content: data.summary,
        kind: 'summary',
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, summaryMsg]);
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Gagal membuat ringkasan.');
    } finally {
      setSummarizing(false);
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendBossMessage();
    }
  };

  const toggleTargetAgent = (agentId: string) => {
    setSelectedTargets((prev) =>
      prev.includes(agentId) ? prev.filter((id) => id !== agentId) : [...prev, agentId],
    );
  };

  const openNewAgentModal = () => {
    setEditingAgent(null);
    setEditorOpen(true);
  };

  const openEditAgentModal = (agent: AgentProfile) => {
    setEditingAgent(agent);
    setEditorOpen(true);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 h-14 px-4 lg:px-6 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm flex items-center justify-between gap-8">
        {/* Zone 1: Brand wordmark (single text element) */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen((v) => !v)}
            className="lg:hidden p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Menu Agen"
          >
            {mobileSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <a
            href="#room"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('room');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            Kamar Komando
          </a>
        </div>

        {/* Zone 2: 4 single-line nav links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          {(
            [
              { id: 'room', label: 'Ruang Obrolan' },
              { id: 'agents', label: 'Daftar Agen' },
              { id: 'vps', label: 'Koneksi VPS' },
              { id: 'workflow', label: 'Alur Diskusi' },
            ] as Array<{ id: NavTab; label: string }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-indigo-600 text-slate-900 dark:text-slate-100 dark:border-indigo-400'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={openNewAgentModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah Agen</span>
          </button>
        </div>
      </header>

      {/* Mobile navigation strip */}
      <div className="md:hidden flex items-center gap-1 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        {(
          [
            { id: 'room', label: 'Ruang Obrolan' },
            { id: 'agents', label: 'Daftar Agen' },
            { id: 'vps', label: 'Koneksi VPS' },
            { id: 'workflow', label: 'Alur Diskusi' },
          ] as Array<{ id: NavTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main Workspace Body */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Left Sidebar (Roster & Boss Controls) */}
        <aside
          className={`${
            mobileSidebarOpen ? 'fixed inset-y-14 left-0 z-40 flex' : 'hidden'
          } lg:static lg:flex w-72 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-y-auto`}
        >
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Tim Agen Aktif</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                {activeAgents.length} / {agents.length} siap
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('agents')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
            >
              Kelola
            </button>
          </div>

          <div className="flex-1 divide-y divide-slate-100 dark:divide-slate-800/70">
            {loadingAgents ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : (
              agents.map((agent) => (
                <div
                  key={agent.id}
                  className={`p-3.5 transition-colors ${
                    agent.active ? '' : 'opacity-55'
                  } hover:bg-slate-50 dark:hover:bg-slate-800/40`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => openEditAgentModal(agent)}
                      className="flex items-start gap-2.5 text-left min-w-0 flex-1"
                    >
                      <AgentEmblemIcon emblem={agent.emblem} accent={agent.accentColor} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {agent.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{agent.role}</div>
                        <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate mt-0.5">
                          {TRANSPORT_SHORT[agent.transport]}
                          {agent.connection.sshHost ? ` · ${agent.connection.sshHost}` : ''}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleActive(agent)}
                      className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                        agent.active
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {agent.active ? 'Aktif' : 'Jeda'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Boss Orchestration Controls */}
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-4 bg-slate-50/70 dark:bg-slate-950/50">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">Mode Diskusi</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('workflow')}
                  className="text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 inline-flex items-center gap-1"
                >
                  <Settings2 className="w-3 h-3" />
                  <span>Detail</span>
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                {(
                  [
                    { id: 'manual', label: 'Manual' },
                    { id: 'round_robin', label: 'Giliran' },
                    { id: 'auto', label: 'Otomatis' },
                  ] as Array<{ id: OrchestrationMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, mode: mode.id }))}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      settings.mode === mode.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-slate-600 dark:text-slate-400">Putaran Otomatis</span>
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  {settings.maxAutoTurns}x
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={6}
                value={settings.maxAutoTurns}
                onChange={(e) => setSettings((s) => ({ ...s, maxAutoTurns: Number(e.target.value) }))}
                className="w-full accent-indigo-600"
              />
            </div>
          </div>
        </aside>

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 flex flex-col">
          {activeTab === 'room' && (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Workspace Toolbar */}
              <div className="px-4 lg:px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                    Ruang Diskusi Utama
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {activeAgents.length} agen aktif
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Mode{' '}
                    {settings.mode === 'manual'
                      ? 'Manual'
                      : settings.mode === 'round_robin'
                        ? 'Bergiliran'
                        : 'Dispatcher Otomatis'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSummarize()}
                    disabled={summarizing || messages.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                  >
                    {summarizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                    <span>Ringkas Keputusan</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMessages([])}
                    disabled={messages.length === 0 || isRunning}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>Bersihkan</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDarkMode((d) => !d)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    aria-label={darkMode ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
                  >
                    {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {toastError && (
                <div className="mx-4 lg:mx-6 mt-3 p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200 text-xs flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{toastError}</span>
                  </div>
                  <button type="button" onClick={() => setToastError(null)} className="hover:underline">
                    Tutup
                  </button>
                </div>
              )}

              {/* Conversation Feed */}
              <div className="flex-1 overflow-y-auto px-4 lg:px-8 py-6">
                <div className="max-w-4xl mx-auto">
                  {messages.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100 text-balance">
                          Berikan arahan pertama untuk tim agen Anda
                        </h1>
                        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                          Setiap agen di ruang ini memiliki karakter dan jalur koneksinya sendiri (SSH Tunnel ke
                          127.0.0.1 VPS, MCP, HTTP API, atau Gemini Server). Anda dapat memanggil agen tertentu lewat{' '}
                          <code className="font-mono text-xs px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                            @NamaAgen
                          </code>{' '}
                          atau membiarkan mereka berdiskusi bergiliran.
                        </p>
                      </div>

                      {needsSetupWarning && (
                        <div className="p-4 rounded-lg border border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
                            <div className="font-semibold">Koneksi SSH Tunnel VPS belum diisi</div>
                            <div>
                              Isi IP VPS &amp; SSH Key pada masing-masing agen di tab Koneksi VPS / Daftar Agen, atau
                              uji interaksi karakter mereka sekarang memakai Gemini Server.
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setActiveTab('vps')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-amber-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                            >
                              <span>Isi Koneksi VPS</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                            {hasServerGeminiKey && (
                              <button
                                type="button"
                                onClick={() => void handleSwitchAllToGemini()}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                <span>Simulasikan via Gemini Server</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="space-y-2.5">
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Contoh arahan cepat untuk memulai:
                        </div>
                        <div className="grid grid-cols-1 gap-2">
                          {QUICK_DIRECTIVES.map((sample, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setComposerText(sample)}
                              className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-left text-xs text-slate-700 dark:text-slate-300 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              {sample}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200/80 dark:divide-slate-800/80 overflow-hidden">
                      {messages.map((msg) => {
                        const agentObj = agents.find((a) => a.id === msg.senderId);
                        const isBoss = msg.senderType === 'boss';
                        const isDirective = msg.kind === 'directive';
                        const isError = msg.kind === 'error';
                        const isSummary = msg.kind === 'summary';

                        return (
                          <article
                            key={msg.id}
                            className={`p-5 sm:p-6 ${
                              isDirective
                                ? 'bg-indigo-50/50 dark:bg-indigo-950/20'
                                : isSummary
                                  ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                                  : isError
                                    ? 'bg-rose-50/50 dark:bg-rose-950/20'
                                    : ''
                            }`}
                          >
                            <div className="flex items-start gap-3.5">
                              {isBoss ? (
                                <div className="w-8 h-8 rounded-lg border border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 flex items-center justify-center text-xs font-bold shrink-0">
                                  BOS
                                </div>
                              ) : isSummary ? (
                                <div className="w-8 h-8 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                                  <FileText className="w-4 h-4" />
                                </div>
                              ) : isError ? (
                                <div className="w-8 h-8 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                                  <AlertCircle className="w-4 h-4" />
                                </div>
                              ) : (
                                <AgentEmblemIcon
                                  emblem={agentObj?.emblem || 'custom'}
                                  accent={agentObj?.accentColor || 'indigo'}
                                  size="md"
                                />
                              )}

                              <div className="flex-1 min-w-0 space-y-2">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    {msg.senderName}
                                  </span>

                                  {msg.senderRole && (
                                    <>
                                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">{msg.senderRole}</span>
                                    </>
                                  )}

                                  {isDirective && (
                                    <>
                                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="font-semibold text-indigo-700 dark:text-indigo-400">
                                        Arahan Bos (Prioritas)
                                      </span>
                                    </>
                                  )}

                                  {isError && (
                                    <>
                                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="font-semibold text-rose-700 dark:text-rose-400">
                                        Koneksi Bermasalah
                                      </span>
                                    </>
                                  )}

                                  {msg.transportUsed && (
                                    <>
                                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="font-mono text-slate-500 dark:text-slate-400">
                                        {TRANSPORT_SHORT[msg.transportUsed]}
                                      </span>
                                    </>
                                  )}

                                  {typeof msg.latencyMs === 'number' && (
                                    <>
                                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="font-mono text-slate-500 dark:text-slate-400">
                                        {msg.latencyMs} ms
                                      </span>
                                    </>
                                  )}

                                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                    ·
                                  </span>
                                  <time className="font-mono text-slate-400 dark:text-slate-500">
                                    {formatClock(msg.createdAt)}
                                  </time>
                                </div>

                                <SafeMessageBody content={msg.content} />

                                {isError && agentObj && (
                                  <div className="pt-1">
                                    <button
                                      type="button"
                                      onClick={() => openEditAgentModal(agentObj)}
                                      className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                                    >
                                      Perbaiki konfigurasi {agentObj.name}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}

                      {speakingAgent && (
                        <div className="p-5 flex items-center justify-between gap-4 bg-slate-50/70 dark:bg-slate-950/40">
                          <div className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
                            <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <span>
                              <strong>{speakingAgent.name}</strong> sedang memproses melalui{' '}
                              <span className="font-mono text-xs">{TRANSPORT_SHORT[speakingAgent.transport]}</span>...
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleStopOrchestration}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Pause className="w-3.5 h-3.5" />
                            <span>Hentikan</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <div ref={feedEndRef} />
                </div>
              </div>

              {/* Boss Composer */}
              <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 lg:px-8 py-4">
                <div className="max-w-4xl mx-auto space-y-3">
                  {/* Target & Message Kind controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">Tujuan:</span>
                      <button
                        type="button"
                        onClick={() => setSelectedTargets([])}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                          selectedTargets.length === 0
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        Sesuai Mode
                      </button>
                      {activeAgents.map((agent) => {
                        const selected = selectedTargets.includes(agent.id);
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            onClick={() => toggleTargetAgent(agent.id)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                              selected
                                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            @{agent.name}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setMessageKind('discussion')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          messageKind === 'discussion'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Diskusi Biasa
                      </button>
                      <button
                        type="button"
                        onClick={() => setMessageKind('directive')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          messageKind === 'directive'
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Arahan Bos
                      </button>
                    </div>
                  </div>

                  {/* Input & Action Buttons */}
                  <div className="flex items-end gap-3">
                    <textarea
                      rows={2}
                      value={composerText}
                      onChange={(e) => setComposerText(e.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      placeholder="Ketik arahan atau pertanyaan sebagai Bos (gunakan @NamaAgen untuk memanggil agen tertentu)..."
                      className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                    />

                    <div className="flex items-center gap-2 shrink-0">
                      {messages.length > 0 && !isRunning && (
                        <button
                          type="button"
                          onClick={() => void handleContinueOneRound()}
                          title="Biarkan para agen melanjutkan diskusi 1 putaran lagi"
                          className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Lanjut 1 Putaran</span>
                        </button>
                      )}

                      {isRunning ? (
                        <button
                          type="button"
                          onClick={handleStopOrchestration}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-lg bg-rose-600 text-white hover:bg-rose-700 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Pause className="w-4 h-4" />
                          <span>Hentikan</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSendBossMessage()}
                          disabled={!composerText.trim()}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Send className="w-4 h-4" />
                          <span>Kirim</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'agents' && (
            <div className="flex-1 overflow-y-auto">
              <AgentsRosterView
                agents={agents}
                hasServerGeminiKey={hasServerGeminiKey}
                onAddAgent={openNewAgentModal}
                onEditAgent={openEditAgentModal}
                onToggleActive={handleToggleActive}
                onTestAgent={async (id) => {
                  await handleTestAgent(id);
                }}
                onDeleteAgent={handleDeleteAgent}
                onSwitchAllToGemini={handleSwitchAllToGemini}
              />
            </div>
          )}

          {activeTab === 'vps' && (
            <div className="flex-1 overflow-y-auto">
              <VpsTunnelView />
            </div>
          )}

          {activeTab === 'workflow' && (
            <div className="flex-1 overflow-y-auto">
              <WorkflowSettingsView
                agents={agents}
                settings={settings}
                messages={messages}
                onChangeSettings={setSettings}
                onMoveAgent={handleMoveAgent}
              />
            </div>
          )}
        </main>
      </div>

      {editorOpen && (
        <AgentEditorModal
          agent={editingAgent}
          hasServerGeminiKey={hasServerGeminiKey}
          onClose={() => setEditorOpen(false)}
          onSave={handleSaveAgent}
          onTest={handleTestAgent}
        />
      )}
    </div>
  );
}
