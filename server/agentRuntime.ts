import http from 'node:http';
import net from 'node:net';
import { GoogleGenAI } from '@google/genai';
import { Client } from 'ssh2';
import type {
  AgentCredentials,
  AgentProfile,
  AgentTestResult,
  ChatMessage,
  OrchestrationSettings,
} from '../src/types/agent.ts';

const REQUEST_TIMEOUT_MS = 30_000;
const SSH_TIMEOUT_MS = 12_000;

const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
]);

function isBlockedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (normalized === '::1' || normalized === '::' || normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
    return true;
  }
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 127 || a === 10) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function validateExternalHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL endpoint tidak valid.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Endpoint harus menggunakan protokol http:// atau https://.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || BLOCKED_HOSTS.has(hostname) || hostname.endsWith('.internal') || isBlockedIp(hostname)) {
    throw new Error(
      'Alamat loopback/privat diblokir pada koneksi langsung. Untuk port localhost VPS, gunakan mode SSH Tunnel.',
    );
  }
  return parsed;
}

export function validateSshHost(rawHost: string): string {
  const host = rawHost.trim();
  if (!host || /[\s/\\@;]/.test(host)) {
    throw new Error('Host/IP VPS SSH tidak valid.');
  }
  const lower = host.toLowerCase();
  if (BLOCKED_HOSTS.has(lower) || lower.endsWith('.internal') || isBlockedIp(lower)) {
    throw new Error('Host SSH tidak boleh menunjuk ke alamat lokal atau metadata cloud.');
  }
  return host;
}

function validateRemoteTunnelTarget(remoteHostRaw?: string, remotePortRaw?: number): { host: string; port: number } {
  const host = (remoteHostRaw || '127.0.0.1').trim();
  if (!/^[a-zA-Z0-9.:-]+$/.test(host)) {
    throw new Error('Target host lokal di VPS tidak valid.');
  }
  const port = Number(remotePortRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Port target di VPS harus berupa angka antara 1 dan 65535.');
  }
  return { host, port };
}

function stripAnsi(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '').trim();
}

function buildSystemInstruction(
  agent: AgentProfile,
  allAgents: AgentProfile[],
  settings: OrchestrationSettings,
): string {
  const peerList = allAgents
    .filter((a) => a.id !== agent.id && a.active)
    .map((a) => `- ${a.name} (${a.role})`)
    .join('\n');

  const lines = [
    `Identitas Anda: ${agent.name}`,
    `Jabatan / Peran: ${agent.role}`,
    `Karakter & Gaya Bicara: ${agent.personality}`,
    '',
    'Instruksi Khusus:',
    agent.systemPrompt || 'Berikan kontribusi sesuai peran Anda secara ringkas dan akurat.',
  ];

  if (settings.includeRoomRoster && peerList) {
    lines.push(
      '',
      'Rekan agen aktif di ruang diskusi ini (dipimpin oleh Bos / Pengguna):',
      peerList,
      '',
      'Aturan Ruang Obrolan:',
      '- Anda berbicara langsung dalam diskusi tim bersama Bos dan rekan agen di atas.',
      '- Tanggapi poin sebelumnya bila relevan, hindari basa-basi berulang, dan patuhi Arahan Bos sebagai prioritas utama.',
      '- Jawab langsung dengan isi pesan Anda tanpa mengawali dengan label nama Anda sendiri.',
    );
  }

  return lines.join('\n');
}

function formatTranscriptForPrompt(
  messages: ChatMessage[],
  agentName: string,
  historyWindow: number,
): { openaiMessages: Array<{ role: 'user' | 'assistant'; content: string }>; plainTranscript: string } {
  const sliced = messages.slice(-Math.max(1, historyWindow));
  const openaiMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  const plainLines: string[] = [];

  for (const msg of sliced) {
    if (msg.kind === 'error') continue;
    const tag =
      msg.senderType === 'boss'
        ? msg.kind === 'directive'
          ? '[BOS - ARAHAN PRIORITAS]'
          : '[BOS]'
        : `[${msg.senderName}${msg.senderRole ? ` · ${msg.senderRole}` : ''}]`;
    const formatted = `${tag}: ${msg.content}`;
    plainLines.push(formatted);

    if (msg.senderType === 'agent' && msg.senderName === agentName) {
      openaiMessages.push({ role: 'assistant', content: msg.content });
    } else {
      openaiMessages.push({ role: 'user', content: formatted });
    }
  }

  return {
    openaiMessages,
    plainTranscript: plainLines.join('\n\n'),
  };
}

function extractTextFromHttpPayload(rawBody: string): string {
  const trimmed = rawBody.trim();
  if (!trimmed) {
    throw new Error('Endpoint mengembalikan respons kosong.');
  }
  try {
    const json = JSON.parse(trimmed) as Record<string, unknown>;

    // OpenAI Chat Completions format
    const choices = json.choices as Array<{ message?: { content?: string }; text?: string }> | undefined;
    if (Array.isArray(choices) && choices.length > 0) {
      const content = choices[0]?.message?.content ?? choices[0]?.text;
      if (typeof content === 'string' && content.trim()) return content.trim();
    }

    // Anthropic Messages format
    const contentBlocks = json.content as Array<{ type?: string; text?: string }> | undefined;
    if (Array.isArray(contentBlocks)) {
      const text = contentBlocks
        .filter((b) => typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n')
        .trim();
      if (text) return text;
    }

    // Ollama /api/chat or /api/generate
    const messageObj = json.message as { content?: string } | undefined;
    if (messageObj && typeof messageObj.content === 'string' && messageObj.content.trim()) {
      return messageObj.content.trim();
    }

    // Generic simple JSON keys
    for (const key of ['reply', 'response', 'text', 'output', 'answer', 'content']) {
      const val = json[key];
      if (typeof val === 'string' && val.trim()) {
        return val.trim();
      }
    }

    if (typeof json.error === 'string') {
      throw new Error(json.error);
    }
    if (json.error && typeof (json.error as { message?: string }).message === 'string') {
      throw new Error((json.error as { message: string }).message);
    }

    return trimmed;
  } catch (err) {
    if (err instanceof SyntaxError) {
      return trimmed;
    }
    throw err;
  }
}

function extractMcpText(jsonRpcResult: Record<string, unknown>): string {
  if (jsonRpcResult.error) {
    const errObj = jsonRpcResult.error as { message?: string; code?: number };
    throw new Error(`MCP Error ${errObj.code ?? ''}: ${errObj.message ?? 'Unknown error'}`.trim());
  }
  const result = jsonRpcResult.result as Record<string, unknown> | undefined;
  if (!result) {
    throw new Error('Respons MCP tidak memiliki field result.');
  }
  const content = result.content as Array<{ type?: string; text?: string }> | undefined;
  if (Array.isArray(content)) {
    const text = content
      .filter((item) => typeof item.text === 'string')
      .map((item) => item.text)
      .join('\n')
      .trim();
    if (text) return text;
  }
  if (typeof result.text === 'string' && result.text.trim()) return result.text.trim();
  if (typeof result.reply === 'string' && result.reply.trim()) return result.reply.trim();
  if (typeof result.output === 'string' && result.output.trim()) return result.output.trim();
  return JSON.stringify(result);
}

async function openSshClient(agent: AgentProfile, creds: AgentCredentials): Promise<Client> {
  const sshHost = validateSshHost(agent.connection.sshHost || '');
  const sshPort = Number(agent.connection.sshPort || 22);
  const sshUser = (agent.connection.sshUser || '').trim();
  if (!sshUser) {
    throw new Error('Username SSH VPS wajib diisi.');
  }
  if (!creds.sshPrivateKey && !creds.sshPassword) {
    throw new Error('Sertakan Private Key SSH atau Password SSH untuk membuka tunnel VPS.');
  }

  return new Promise<Client>((resolve, reject) => {
    const client = new Client();
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        client.end();
        reject(new Error(`Koneksi SSH ke ${sshHost}:${sshPort} timeout setelah ${SSH_TIMEOUT_MS / 1000} detik.`));
      }
    }, SSH_TIMEOUT_MS);

    client
      .on('ready', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(client);
        }
      })
      .on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`Gagal terhubung SSH ke ${sshHost}:${sshPort}: ${err.message}`));
        }
      })
      .connect({
        host: sshHost,
        port: sshPort,
        username: sshUser,
        privateKey: creds.sshPrivateKey || undefined,
        password: creds.sshPassword || undefined,
        readyTimeout: SSH_TIMEOUT_MS,
      });
  });
}

async function httpRequestOverSshTunnel(
  client: Client,
  targetHost: string,
  targetPort: number,
  options: {
    method: 'GET' | 'POST';
    path: string;
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    client.forwardOut('127.0.0.1', 0, targetHost, targetPort, (err, stream) => {
      if (err) {
        reject(new Error(`SSH Tunnel gagal meneruskan ke ${targetHost}:${targetPort} di VPS: ${err.message}`));
        return;
      }

      const req = http.request(
        {
          hostname: targetHost,
          port: targetPort,
          path: options.path.startsWith('/') ? options.path : `/${options.path}`,
          method: options.method,
          headers: {
            Host: `${targetHost}:${targetPort}`,
            Connection: 'close',
            ...(options.headers ?? {}),
          },
          createConnection: () => stream,
          agent: false,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => {
            resolve({
              status: res.statusCode ?? 200,
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
        },
      );

      req.setTimeout(REQUEST_TIMEOUT_MS, () => {
        req.destroy(new Error(`Permintaan HTTP melalui SSH Tunnel timeout (${REQUEST_TIMEOUT_MS / 1000}s).`));
      });

      req.on('error', (reqErr) => {
        reject(new Error(`Error HTTP di dalam SSH Tunnel: ${reqErr.message}`));
      });

      if (options.body) {
        req.write(options.body);
      }
      req.end();
    });
  });
}

async function fetchDirectWithTimeout(
  url: string,
  init: RequestInit,
): Promise<{ status: number; body: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const body = await res.text();
    return { status: res.status, body };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Permintaan ke endpoint timeout setelah ${REQUEST_TIMEOUT_MS / 1000} detik.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function testAgentConnection(
  agent: AgentProfile,
  creds: AgentCredentials,
): Promise<AgentTestResult> {
  const start = Date.now();
  const testedAt = new Date().toISOString();

  try {
    if (agent.transport === 'gemini_server') {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return {
          ok: false,
          latencyMs: Date.now() - start,
          detail: 'GEMINI_API_KEY belum terpasang di Settings > Secrets pada server.',
          testedAt,
        };
      }
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const model = agent.connection.model?.trim() || 'gemini-4-hydrogen';
      const resp = await ai.models.generateContent({
        model,
        contents: 'Balas singkat satu kata: SIAP.',
      });
      return {
        ok: true,
        latencyMs: Date.now() - start,
        detail: `Gemini Server aktif (${model}): "${(resp.text ?? 'SIAP').trim().slice(0, 40)}"`,
        testedAt,
      };
    }

    if (agent.transport === 'ssh_tunnel_http' || agent.transport === 'ssh_tunnel_mcp') {
      const target = validateRemoteTunnelTarget(agent.connection.remoteHost, agent.connection.remotePort);
      const client = await openSshClient(agent, creds);
      try {
        if (agent.transport === 'ssh_tunnel_mcp') {
          const mcpPath = agent.connection.apiPath?.trim() || '/mcp';
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          };
          if (creds.apiKey) headers.Authorization = `Bearer ${creds.apiKey}`;

          const initPayload = JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
              protocolVersion: '2024-11-05',
              capabilities: {},
              clientInfo: { name: 'kamar-komando', version: '1.0.0' },
            },
          });
          const initRes = await httpRequestOverSshTunnel(client, target.host, target.port, {
            method: 'POST',
            path: mcpPath,
            headers,
            body: initPayload,
          });
          if (initRes.status >= 400) {
            throw new Error(`MCP server merespons HTTP ${initRes.status}: ${initRes.body.slice(0, 160)}`);
          }

          const toolsPayload = JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/list',
            params: {},
          });
          const toolsRes = await httpRequestOverSshTunnel(client, target.host, target.port, {
            method: 'POST',
            path: mcpPath,
            headers,
            body: toolsPayload,
          });
          let tools: string[] = [];
          try {
            const parsed = JSON.parse(toolsRes.body) as { result?: { tools?: Array<{ name?: string }> } };
            if (Array.isArray(parsed.result?.tools)) {
              tools = parsed.result.tools.map((t) => t.name || 'unnamed').filter(Boolean);
            }
          } catch {
            // Optional parse if server returns SSE or non-standard init response
          }

          return {
            ok: true,
            latencyMs: Date.now() - start,
            detail: `SSH Tunnel ke ${target.host}:${target.port}${mcpPath} aktif (${tools.length} MCP tool terdeteksi).`,
            testedAt,
            tools,
          };
        }

        const probePath = agent.connection.apiPath?.trim() || '/v1/chat/completions';
        const healthPath = probePath.includes('/v1/chat/completions') ? '/v1/models' : '/';
        const headers: Record<string, string> = {};
        if (creds.apiKey) headers.Authorization = `Bearer ${creds.apiKey}`;

        const res = await httpRequestOverSshTunnel(client, target.host, target.port, {
          method: 'GET',
          path: healthPath,
          headers,
        });
        return {
          ok: res.status < 500,
          latencyMs: Date.now() - start,
          detail: `SSH Tunnel ke ${target.host}:${target.port} terbuka (HTTP ${res.status} pada ${healthPath}).`,
          testedAt,
        };
      } finally {
        client.end();
      }
    }

    if (agent.transport === 'http_api') {
      const parsed = validateExternalHttpUrl(agent.connection.endpointUrl || '');
      const headers: Record<string, string> = {};
      if (creds.apiKey) headers.Authorization = `Bearer ${creds.apiKey}`;
      const modelsUrl = parsed.toString().includes('/v1/chat/completions')
        ? parsed.toString().replace(/\/v1\/chat\/completions\/?$/, '/v1/models')
        : parsed.toString();
      const res = await fetchDirectWithTimeout(modelsUrl, { method: 'GET', headers });
      return {
        ok: res.status < 500,
        latencyMs: Date.now() - start,
        detail: `Endpoint HTTP ${parsed.hostname} merespons status ${res.status}.`,
        testedAt,
      };
    }

    if (agent.transport === 'mcp_http') {
      const parsed = validateExternalHttpUrl(agent.connection.endpointUrl || '');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      };
      if (creds.apiKey) headers.Authorization = `Bearer ${creds.apiKey}`;
      const res = await fetchDirectWithTimeout(parsed.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {},
        }),
      });
      let tools: string[] = [];
      try {
        const json = JSON.parse(res.body) as { result?: { tools?: Array<{ name?: string }> } };
        if (Array.isArray(json.result?.tools)) {
          tools = json.result.tools.map((t) => t.name || 'unnamed');
        }
      } catch {
        // Ignore parse failure on health probe
      }
      return {
        ok: res.status >= 200 && res.status < 400,
        latencyMs: Date.now() - start,
        detail: `MCP HTTP ${parsed.hostname} aktif (HTTP ${res.status}, ${tools.length} tool).`,
        testedAt,
        tools,
      };
    }

    if (agent.transport === 'ssh_cli') {
      const client = await openSshClient(agent, creds);
      try {
        const whoami = await new Promise<string>((resolve, reject) => {
          client.exec('uname -n && echo OK', (err, stream) => {
            if (err) {
              reject(err);
              return;
            }
            let out = '';
            stream.on('data', (chunk: Buffer) => {
              out += chunk.toString('utf8');
            });
            stream.on('close', () => resolve(out.trim()));
          });
        });
        return {
          ok: true,
          latencyMs: Date.now() - start,
          detail: `SSH CLI siap pada host: ${whoami.replace(/\s+/g, ' / ')}`,
          testedAt,
        };
      } finally {
        client.end();
      }
    }

    return {
      ok: false,
      latencyMs: Date.now() - start,
      detail: 'Tipe transport tidak dikenali.',
      testedAt,
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      detail: error instanceof Error ? error.message : 'Gagal menguji koneksi.',
      testedAt,
    };
  }
}

export async function probeSshTunnelPort(input: {
  sshHost: string;
  sshPort?: number;
  sshUser: string;
  sshPassword?: string;
  sshPrivateKey?: string;
  remoteHost?: string;
  remotePort: number;
  probePath?: string;
}): Promise<AgentTestResult> {
  const start = Date.now();
  const testedAt = new Date().toISOString();
  try {
    const dummyAgent: AgentProfile = {
      id: 'probe',
      name: 'Probe',
      role: 'Probe',
      personality: '',
      systemPrompt: '',
      emblem: 'custom',
      accentColor: 'slate',
      active: true,
      order: 0,
      transport: 'ssh_tunnel_http',
      connection: {
        sshHost: input.sshHost,
        sshPort: input.sshPort || 22,
        sshUser: input.sshUser,
        remoteHost: input.remoteHost || '127.0.0.1',
        remotePort: input.remotePort,
        apiPath: input.probePath || '/',
      },
    };
    const creds: AgentCredentials = {
      sshPassword: input.sshPassword,
      sshPrivateKey: input.sshPrivateKey,
    };
    const target = validateRemoteTunnelTarget(dummyAgent.connection.remoteHost, dummyAgent.connection.remotePort);
    const client = await openSshClient(dummyAgent, creds);
    try {
      const res = await httpRequestOverSshTunnel(client, target.host, target.port, {
        method: 'GET',
        path: input.probePath || '/',
      });
      return {
        ok: true,
        latencyMs: Date.now() - start,
        detail: `Tunnel SSH -> ${target.host}:${target.port} berhasil! Layanan lokal merespons HTTP ${res.status}.`,
        testedAt,
      };
    } finally {
      client.end();
    }
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      detail: err instanceof Error ? err.message : 'Probe SSH Tunnel gagal.',
      testedAt,
    };
  }
}

export async function executeAgentTurn(
  agent: AgentProfile,
  creds: AgentCredentials,
  allAgents: AgentProfile[],
  messages: ChatMessage[],
  settings: OrchestrationSettings,
): Promise<{ content: string; latencyMs: number }> {
  const start = Date.now();
  const systemInstruction = buildSystemInstruction(agent, allAgents, settings);
  const { openaiMessages, plainTranscript } = formatTranscriptForPrompt(
    messages,
    agent.name,
    settings.historyWindow,
  );

  if (agent.transport === 'gemini_server') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        `Agen ${agent.name} memakai Gemini Server, namun GEMINI_API_KEY belum tersedia di Settings > Secrets.`,
      );
    }
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const model = agent.connection.model?.trim() || 'gemini-4-hydrogen';
    const prompt = [
      'Berikut adalah transkrip ruang diskusi saat ini:',
      '',
      plainTranscript || '(Belum ada pesan. Mulailah diskusi sesuai peran Anda.)',
      '',
      `Sekarang giliran ${agent.name} berbicara. Berikan respons yang tajam, relevan dengan karakter Anda, dan langsung ke inti persoalan.`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction,
      },
    });

    const text = (response.text ?? '').trim();
    if (!text) {
      throw new Error(`Agen ${agent.name} mengembalikan respons kosong.`);
    }
    return { content: text, latencyMs: Date.now() - start };
  }

  if (agent.transport === 'ssh_tunnel_http') {
    const target = validateRemoteTunnelTarget(agent.connection.remoteHost, agent.connection.remotePort);
    const apiPath = agent.connection.apiPath?.trim() || '/v1/chat/completions';
    const client = await openSshClient(agent, creds);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (creds.apiKey) {
        headers.Authorization = `Bearer ${creds.apiKey}`;
      }
      const payload = JSON.stringify({
        model: agent.connection.model?.trim() || agent.name.toLowerCase(),
        messages: [
          { role: 'system', content: systemInstruction },
          ...openaiMessages,
        ],
        // Extra fields useful for custom lightweight VPS wrappers
        agent_name: agent.name,
        system_prompt: systemInstruction,
        prompt: plainTranscript,
      });
      const res = await httpRequestOverSshTunnel(client, target.host, target.port, {
        method: 'POST',
        path: apiPath,
        headers,
        body: payload,
      });
      if (res.status >= 400) {
        throw new Error(`HTTP ${res.status} dari ${target.host}:${target.port}${apiPath}: ${res.body.slice(0, 240)}`);
      }
      return {
        content: extractTextFromHttpPayload(res.body),
        latencyMs: Date.now() - start,
      };
    } finally {
      client.end();
    }
  }

  if (agent.transport === 'ssh_tunnel_mcp') {
    const target = validateRemoteTunnelTarget(agent.connection.remoteHost, agent.connection.remotePort);
    const mcpPath = agent.connection.apiPath?.trim() || '/mcp';
    const toolName = agent.connection.mcpToolName?.trim() || 'chat';
    const client = await openSshClient(agent, creds);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      };
      if (creds.apiKey) {
        headers.Authorization = `Bearer ${creds.apiKey}`;
      }
      const rpcBody = JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: {
            agent: agent.name,
            system_prompt: systemInstruction,
            prompt: plainTranscript,
            messages: openaiMessages,
          },
        },
      });
      const res = await httpRequestOverSshTunnel(client, target.host, target.port, {
        method: 'POST',
        path: mcpPath,
        headers,
        body: rpcBody,
      });
      if (res.status >= 400) {
        throw new Error(`MCP HTTP ${res.status} dari ${target.host}:${target.port}${mcpPath}: ${res.body.slice(0, 240)}`);
      }
      const parsed = JSON.parse(res.body) as Record<string, unknown>;
      return {
        content: extractMcpText(parsed),
        latencyMs: Date.now() - start,
      };
    } finally {
      client.end();
    }
  }

  if (agent.transport === 'http_api') {
    const parsedUrl = validateExternalHttpUrl(agent.connection.endpointUrl || '');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (creds.apiKey) {
      headers.Authorization = `Bearer ${creds.apiKey}`;
    }
    const payload = JSON.stringify({
      model: agent.connection.model?.trim() || agent.name.toLowerCase(),
      messages: [
        { role: 'system', content: systemInstruction },
        ...openaiMessages,
      ],
      agent_name: agent.name,
      system_prompt: systemInstruction,
      prompt: plainTranscript,
    });
    const res = await fetchDirectWithTimeout(parsedUrl.toString(), {
      method: 'POST',
      headers,
      body: payload,
    });
    if (res.status >= 400) {
      throw new Error(`HTTP ${res.status}: ${res.body.slice(0, 240)}`);
    }
    return {
      content: extractTextFromHttpPayload(res.body),
      latencyMs: Date.now() - start,
    };
  }

  if (agent.transport === 'mcp_http') {
    const parsedUrl = validateExternalHttpUrl(agent.connection.endpointUrl || '');
    const toolName = agent.connection.mcpToolName?.trim() || 'chat';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (creds.apiKey) {
      headers.Authorization = `Bearer ${creds.apiKey}`;
    }
    const res = await fetchDirectWithTimeout(parsedUrl.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: {
            agent: agent.name,
            system_prompt: systemInstruction,
            prompt: plainTranscript,
            messages: openaiMessages,
          },
        },
      }),
    });
    if (res.status >= 400) {
      throw new Error(`MCP HTTP ${res.status}: ${res.body.slice(0, 240)}`);
    }
    const parsed = JSON.parse(res.body) as Record<string, unknown>;
    return {
      content: extractMcpText(parsed),
      latencyMs: Date.now() - start,
    };
  }

  if (agent.transport === 'ssh_cli') {
    const cliCommand = (agent.connection.cliCommand || '').trim();
    if (!cliCommand) {
      throw new Error('Perintah CLI untuk agen SSH belum diisi.');
    }
    const client = await openSshClient(agent, creds);
    try {
      const stdinPayload = JSON.stringify({
        agent: agent.name,
        system_prompt: systemInstruction,
        prompt: plainTranscript,
        messages: openaiMessages,
      });
      const output = await new Promise<string>((resolve, reject) => {
        client.exec(cliCommand, (err, stream) => {
          if (err) {
            reject(new Error(`Gagal menjalankan perintah SSH CLI: ${err.message}`));
            return;
          }
          let stdout = '';
          let stderr = '';
          const timer = setTimeout(() => {
            stream.close();
            reject(new Error(`Eksekusi SSH CLI timeout setelah ${REQUEST_TIMEOUT_MS / 1000} detik.`));
          }, REQUEST_TIMEOUT_MS);

          stream.on('data', (chunk: Buffer) => {
            stdout += chunk.toString('utf8');
          });
          stream.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString('utf8');
          });
          stream.on('close', (code: number | null) => {
            clearTimeout(timer);
            const cleaned = stripAnsi(stdout);
            if (code && code !== 0 && !cleaned) {
              reject(new Error(`SSH CLI keluar dengan kode ${code}: ${stripAnsi(stderr) || 'tanpa output'}`));
              return;
            }
            if (!cleaned) {
              reject(new Error(`SSH CLI tidak menghasilkan output. ${stripAnsi(stderr)}`.trim()));
              return;
            }
            resolve(cleaned);
          });

          // Pass payload safely through stdin to prevent shell interpolation issues
          stream.write(`${stdinPayload}\n`);
          stream.end();
        });
      });

      return {
        content: extractTextFromHttpPayload(output),
        latencyMs: Date.now() - start,
      };
    } finally {
      client.end();
    }
  }

  throw new Error(`Transport ${agent.transport} belum didukung.`);
}

export async function chooseNextAutoAgent(
  activeAgents: AgentProfile[],
  messages: ChatMessage[],
  lastSpeakerId?: string,
): Promise<AgentProfile | null> {
  if (activeAgents.length === 0) return null;
  const latest = messages[messages.length - 1];

  // 1. Check explicit @mention in the latest message
  if (latest) {
    const lower = latest.content.toLowerCase();
    for (const agent of activeAgents) {
      if (agent.id !== latest.senderId && lower.includes(`@${agent.name.toLowerCase()}`)) {
        return agent;
      }
    }
  }

  // 2. Try lightweight Gemini router if server key exists
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && activeAgents.length > 1) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const candidates = activeAgents
        .filter((a) => a.id !== lastSpeakerId)
        .map((a) => `${a.id}: ${a.name} (${a.role})`)
        .join('\n');
      const recent = messages
        .slice(-5)
        .map((m) => `${m.senderName}: ${m.content}`)
        .join('\n');

      const resp = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `Pilih SATU ID agen yang paling relevan menjawab berikutnya berdasarkan konteks diskusi.\n\nKandidat:\n${candidates}\n\nDiskusi terakhir:\n${recent}\n\nBalas HANYA dengan ID agen persis seperti di daftar kandidat.`,
      });
      const chosenId = (resp.text ?? '').trim().split(/\s+/)[0];
      const match = activeAgents.find((a) => a.id === chosenId && a.id !== lastSpeakerId);
      if (match) return match;
    } catch {
      // Fallback to round-robin below
    }
  }

  // 3. Clean round-robin fallback
  if (!lastSpeakerId) return activeAgents[0];
  const idx = activeAgents.findIndex((a) => a.id === lastSpeakerId);
  return activeAgents[(idx + 1) % activeAgents.length];
}

export async function summarizeRoomDiscussion(messages: ChatMessage[]): Promise<string> {
  const validMessages = messages.filter((m) => m.kind !== 'error' && m.kind !== 'summary');
  if (validMessages.length === 0) {
    throw new Error('Belum ada pesan untuk dirangkum.');
  }

  const transcript = validMessages
    .slice(-30)
    .map((m) => `${m.senderName}${m.kind === 'directive' ? ' [ARAHAN BOS]' : ''}: ${m.content}`)
    .join('\n\n');

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    // Deterministic local summary if no server Gemini key is configured
    const participants = Array.from(new Set(validMessages.map((m) => m.senderName))).join(', ');
    const directives = validMessages.filter((m) => m.kind === 'directive');
    const latestAgentMsgs = validMessages.filter((m) => m.senderType === 'agent').slice(-3);
    return [
      `Ringkasan Sesi (${validMessages.length} pesan · Peserta: ${participants})`,
      '',
      directives.length > 0
        ? `Arahan Bos Terakhir: ${directives[directives.length - 1].content}`
        : 'Arahan Bos Terakhir: Belum ada arahan prioritas eksplisit.',
      '',
      'Poin Terbaru dari Agen:',
      ...latestAgentMsgs.map((m) => `- ${m.senderName}: ${m.content.slice(0, 180)}${m.content.length > 180 ? '...' : ''}`),
    ].join('\n');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const resp = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Buat ringkasan eksekutif berbahasa Indonesia untuk Bos dari diskusi multi-agen berikut. Pisahkan menjadi: (1) Keputusan Inti, (2) Poin Masing-Masing Agen, dan (3) Langkah Eksekusi Berikutnya.\n\nTranskrip:\n${transcript}`,
  });

  return (resp.text ?? '').trim() || 'Ringkasan tidak tersedia.';
}
