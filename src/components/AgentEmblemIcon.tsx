import type { AgentAccent, AgentEmblem, TransportType } from '../types/agent';

export const TRANSPORT_LABELS: Record<TransportType, string> = {
  ssh_tunnel_http: 'SSH Tunnel -> HTTP API',
  ssh_tunnel_mcp: 'SSH Tunnel -> MCP Server',
  http_api: 'HTTP API Langsung',
  mcp_http: 'MCP HTTP Langsung',
  ssh_cli: 'SSH CLI Bridge',
  gemini_server: 'Gemini Server',
};

export const TRANSPORT_SHORT: Record<TransportType, string> = {
  ssh_tunnel_http: 'SSH Tunnel · HTTP',
  ssh_tunnel_mcp: 'SSH Tunnel · MCP',
  http_api: 'HTTP API',
  mcp_http: 'MCP HTTP',
  ssh_cli: 'SSH CLI',
  gemini_server: 'Gemini Server',
};

const ACCENT_CLASSES: Record<AgentAccent, string> = {
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70',
  amber: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
  rose: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70',
  sky: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/70',
  slate: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

interface AgentEmblemIconProps {
  emblem: AgentEmblem;
  accent: AgentAccent;
  size?: 'sm' | 'md' | 'lg';
}

export function AgentEmblemIcon({ emblem, accent, size = 'md' }: AgentEmblemIconProps) {
  const sizeClass =
    size === 'sm' ? 'w-7 h-7 rounded-md' : size === 'lg' ? 'w-10 h-10 rounded-lg' : 'w-8 h-8 rounded-lg';
  const svgSize = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';

  return (
    <div
      className={`inline-flex items-center justify-center shrink-0 border ${sizeClass} ${ACCENT_CLASSES[accent]}`}
      aria-hidden="true"
    >
      {emblem === 'hermes' && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={svgSize}>
          <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
          <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
        </svg>
      )}
      {emblem === 'openclaw' && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={svgSize}>
          <path d="M8 6L3 12l5 6" />
          <path d="M16 6l5 6-5 6" />
          <path d="M13.5 4l-3 16" />
        </svg>
      )}
      {emblem === 'muse' && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={svgSize}>
          <path d="M12 3c4.5 3.2 7 7.2 7 11a7 7 0 11-14 0c0-3.8 2.5-7.8 7-11z" />
          <path d="M12 9v9" />
        </svg>
      )}
      {emblem === 'custom' && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={svgSize}>
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      )}
    </div>
  );
}
