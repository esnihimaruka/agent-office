export type TransportType =
  | 'ssh_tunnel_http'
  | 'ssh_tunnel_mcp'
  | 'http_api'
  | 'mcp_http'
  | 'ssh_cli'
  | 'gemini_server';

export type AgentEmblem = 'hermes' | 'openclaw' | 'muse' | 'custom';

export type AgentAccent = 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky' | 'slate';

export interface AgentConnectionPublic {
  endpointUrl?: string;
  apiPath?: string;
  model?: string;
  mcpToolName?: string;
  sshHost?: string;
  sshPort?: number;
  sshUser?: string;
  remoteHost?: string;
  remotePort?: number;
  cliCommand?: string;
  hasApiKey?: boolean;
  hasSshPassword?: boolean;
  hasSshPrivateKey?: boolean;
}

export interface AgentCredentials {
  apiKey?: string;
  sshPassword?: string;
  sshPrivateKey?: string;
}

export interface AgentTestResult {
  ok: boolean;
  latencyMs: number;
  detail: string;
  testedAt: string;
  tools?: string[];
}

export interface AgentProfile {
  id: string;
  name: string;
  role: string;
  personality: string;
  systemPrompt: string;
  emblem: AgentEmblem;
  accentColor: AgentAccent;
  active: boolean;
  order: number;
  transport: TransportType;
  connection: AgentConnectionPublic;
  lastTest?: AgentTestResult;
}

export interface AgentSavePayload extends Omit<AgentProfile, 'connection' | 'lastTest'> {
  connection: AgentConnectionPublic;
  credentials?: AgentCredentials;
}

export type MessageKind = 'discussion' | 'directive' | 'summary' | 'error';

export interface ChatMessage {
  id: string;
  senderType: 'boss' | 'agent' | 'system';
  senderId: string;
  senderName: string;
  senderRole?: string;
  content: string;
  kind: MessageKind;
  mentions?: string[];
  transportUsed?: TransportType;
  latencyMs?: number;
  createdAt: string;
}

export type OrchestrationMode = 'manual' | 'round_robin' | 'auto';

export interface OrchestrationSettings {
  mode: OrchestrationMode;
  maxAutoTurns: number;
  historyWindow: number;
  includeRoomRoster: boolean;
}
