import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  chooseNextAutoAgent,
  executeAgentTurn,
  probeSshTunnelPort,
  summarizeRoomDiscussion,
  testAgentConnection,
} from './server/agentRuntime.ts';
import type {
  AgentCredentials,
  AgentProfile,
  AgentSavePayload,
  ChatMessage,
  OrchestrationSettings,
} from './src/types/agent.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const agentsStore = new Map<string, AgentProfile>();
const credentialsStore = new Map<string, AgentCredentials>();

function seedInitialAgents(): void {
  const starters: AgentProfile[] = [
    {
      id: 'hermes',
      name: 'Hermes',
      role: 'Ahli Riset & Strategi',
      personality: 'Analitis, kritis, terstruktur, fokus pada logika bisnis dan risiko teknis.',
      systemPrompt:
        'Anda adalah Hermes, ahli strategi dan riset sistem. Evaluasi setiap ide dari sisi arsitektur, kelayakan, dan potensi bottleneck sebelum menyetujui langkah eksekusi.',
      emblem: 'hermes',
      accentColor: 'indigo',
      active: true,
      order: 1,
      transport: 'ssh_tunnel_http',
      connection: {
        sshHost: '',
        sshPort: 22,
        sshUser: 'root',
        remoteHost: '127.0.0.1',
        remotePort: 8000,
        apiPath: '/v1/chat/completions',
        model: 'hermes-vps',
        hasApiKey: false,
        hasSshPassword: false,
        hasSshPrivateKey: false,
      },
    },
    {
      id: 'muse',
      name: 'Muse',
      role: 'Direktur Kreatif & Konsep',
      personality: 'Imajinatif, ekspresif, tajam dalam merangkai sudut pandang baru dan pengalaman pengguna.',
      systemPrompt:
        'Anda adalah Muse, perancang konsep kreatif dan komunikasi produk. Berikan gagasan segar, sudut pandang berbeda, dan rumuskan pesan yang mudah dipahami manusia.',
      emblem: 'muse',
      accentColor: 'amber',
      active: true,
      order: 2,
      transport: 'ssh_tunnel_mcp',
      connection: {
        sshHost: '',
        sshPort: 22,
        sshUser: 'root',
        remoteHost: '127.0.0.1',
        remotePort: 8080,
        apiPath: '/mcp',
        mcpToolName: 'chat',
        model: 'muse-mcp',
        hasApiKey: false,
        hasSshPassword: false,
        hasSshPrivateKey: false,
      },
    },
    {
      id: 'openclaw',
      name: 'OpenClaw',
      role: 'Eksekutor Otomasi & VPS',
      personality: 'Ringkas, pragmatis, berorientasi implementasi teknis, skrip, dan langkah konkret.',
      systemPrompt:
        'Anda adalah OpenClaw, eksekutor teknis yang menerjemahkan keputusan diskusi menjadi rencana eksekusi, perintah, dan konfigurasi yang siap jalan.',
      emblem: 'openclaw',
      accentColor: 'emerald',
      active: true,
      order: 3,
      transport: 'ssh_tunnel_http',
      connection: {
        sshHost: '',
        sshPort: 22,
        sshUser: 'root',
        remoteHost: '127.0.0.1',
        remotePort: 3001,
        apiPath: '/v1/chat/completions',
        model: 'openclaw-agent',
        hasApiKey: false,
        hasSshPassword: false,
        hasSshPrivateKey: false,
      },
    },
  ];

  for (const agent of starters) {
    agentsStore.set(agent.id, agent);
    credentialsStore.set(agent.id, {});
  }
}

seedInitialAgents();

function sanitizeAgent(agent: AgentProfile): AgentProfile {
  const creds = credentialsStore.get(agent.id) || {};
  return {
    ...agent,
    connection: {
      ...agent.connection,
      hasApiKey: Boolean(creds.apiKey),
      hasSshPassword: Boolean(creds.sshPassword),
      hasSshPrivateKey: Boolean(creds.sshPrivateKey),
    },
  };
}

function listSanitizedAgents(): AgentProfile[] {
  return Array.from(agentsStore.values())
    .sort((a, b) => a.order - b.order)
    .map(sanitizeAgent);
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  // List agents (secrets never leave server)
  app.get('/api/agents', (_req, res) => {
    res.json({
      agents: listSanitizedAgents(),
      hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // Create or update agent
  app.post('/api/agents', (req, res) => {
    const body = req.body as Partial<AgentSavePayload> | undefined;
    if (!body || typeof body.name !== 'string' || !body.name.trim()) {
      res.status(400).json({ error: 'Nama agen wajib diisi.' });
      return;
    }

    const id =
      typeof body.id === 'string' && body.id.trim()
        ? body.id.trim().replace(/[^a-zA-Z0-9_-]/g, '')
        : `agent-${Date.now()}`;

    const existing = agentsStore.get(id);
    const existingCreds = credentialsStore.get(id) || {};

    const nextCreds: AgentCredentials = { ...existingCreds };
    if (body.credentials) {
      if (typeof body.credentials.apiKey === 'string') {
        const trimmed = body.credentials.apiKey.trim();
        if (trimmed) nextCreds.apiKey = trimmed;
      }
      if (typeof body.credentials.sshPassword === 'string') {
        const trimmed = body.credentials.sshPassword;
        if (trimmed) nextCreds.sshPassword = trimmed;
      }
      if (typeof body.credentials.sshPrivateKey === 'string') {
        const trimmed = body.credentials.sshPrivateKey.trim();
        if (trimmed) nextCreds.sshPrivateKey = trimmed;
      }
    }

    // Allow explicit secret clearing flags if passed
    const connInput = body.connection || {};
    if (connInput.hasApiKey === false) delete nextCreds.apiKey;
    if (connInput.hasSshPassword === false) delete nextCreds.sshPassword;
    if (connInput.hasSshPrivateKey === false) delete nextCreds.sshPrivateKey;

    const nextProfile: AgentProfile = {
      id,
      name: body.name.trim().slice(0, 60),
      role: (body.role || 'Asisten Spesialis').trim().slice(0, 100),
      personality: (body.personality || 'Fokus, kooperatif, dan profesional.').trim().slice(0, 400),
      systemPrompt: (body.systemPrompt || '').trim().slice(0, 4000),
      emblem: body.emblem || existing?.emblem || 'custom',
      accentColor: body.accentColor || existing?.accentColor || 'sky',
      active: typeof body.active === 'boolean' ? body.active : existing?.active ?? true,
      order: typeof body.order === 'number' ? body.order : existing?.order ?? agentsStore.size + 1,
      transport: body.transport || existing?.transport || 'ssh_tunnel_http',
      connection: {
        endpointUrl: connInput.endpointUrl?.trim() || '',
        apiPath: connInput.apiPath?.trim() || '',
        model: connInput.model?.trim() || '',
        mcpToolName: connInput.mcpToolName?.trim() || '',
        sshHost: connInput.sshHost?.trim() || '',
        sshPort: Number(connInput.sshPort) || 22,
        sshUser: connInput.sshUser?.trim() || 'root',
        remoteHost: connInput.remoteHost?.trim() || '127.0.0.1',
        remotePort: Number(connInput.remotePort) || 8000,
        cliCommand: connInput.cliCommand?.trim() || '',
      },
      lastTest: existing?.lastTest,
    };

    agentsStore.set(id, nextProfile);
    credentialsStore.set(id, nextCreds);

    res.json({ agent: sanitizeAgent(nextProfile) });
  });

  // Delete agent
  app.delete('/api/agents/:id', (req, res) => {
    const id = req.params.id;
    if (!agentsStore.has(id)) {
      res.status(404).json({ error: 'Agen tidak ditemukan.' });
      return;
    }
    agentsStore.delete(id);
    credentialsStore.delete(id);
    res.json({ ok: true });
  });

  // Test real agent connection
  app.post('/api/agents/:id/test', async (req, res) => {
    const agent = agentsStore.get(req.params.id);
    if (!agent) {
      res.status(404).json({ error: 'Agen tidak ditemukan.' });
      return;
    }
    const creds = credentialsStore.get(agent.id) || {};
    const result = await testAgentConnection(agent, creds);
    agent.lastTest = result;
    agentsStore.set(agent.id, agent);
    res.json({ result, agent: sanitizeAgent(agent) });
  });

  // Standalone SSH Tunnel probe
  app.post('/api/tunnel/probe', async (req, res) => {
    const body = req.body as {
      sshHost?: string;
      sshPort?: number;
      sshUser?: string;
      sshPassword?: string;
      sshPrivateKey?: string;
      remoteHost?: string;
      remotePort?: number;
      probePath?: string;
    };

    if (!body?.sshHost || !body?.sshUser || !body?.remotePort) {
      res.status(400).json({ error: 'Host SSH, Username SSH, dan Port lokal VPS wajib diisi.' });
      return;
    }

    const result = await probeSshTunnelPort({
      sshHost: body.sshHost,
      sshPort: body.sshPort,
      sshUser: body.sshUser,
      sshPassword: body.sshPassword,
      sshPrivateKey: body.sshPrivateKey,
      remoteHost: body.remoteHost,
      remotePort: Number(body.remotePort),
      probePath: body.probePath,
    });
    res.json({ result });
  });

  // Execute one agent turn in the room
  app.post('/api/orchestrate/turn', async (req, res) => {
    const body = req.body as {
      agentId?: string;
      messages?: ChatMessage[];
      settings?: OrchestrationSettings;
    };

    if (!body?.agentId) {
      res.status(400).json({ error: 'agentId wajib disertakan.' });
      return;
    }

    const agent = agentsStore.get(body.agentId);
    if (!agent) {
      res.status(404).json({ error: 'Agen tidak ditemukan di server.' });
      return;
    }

    const creds = credentialsStore.get(agent.id) || {};
    const settings: OrchestrationSettings = {
      mode: body.settings?.mode || 'round_robin',
      maxAutoTurns: Number(body.settings?.maxAutoTurns) || 3,
      historyWindow: Number(body.settings?.historyWindow) || 20,
      includeRoomRoster: body.settings?.includeRoomRoster ?? true,
    };

    try {
      const { content, latencyMs } = await executeAgentTurn(
        agent,
        creds,
        listSanitizedAgents(),
        Array.isArray(body.messages) ? body.messages : [],
        settings,
      );

      const message: ChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        senderType: 'agent',
        senderId: agent.id,
        senderName: agent.name,
        senderRole: agent.role,
        content,
        kind: 'discussion',
        transportUsed: agent.transport,
        latencyMs,
        createdAt: new Date().toISOString(),
      };

      res.json({ message });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Gagal menghubungi agen.';
      res.status(502).json({
        error: errMsg,
        agentId: agent.id,
        agentName: agent.name,
      });
    }
  });

  // Choose next speaker in Auto-Router mode
  app.post('/api/orchestrate/route', async (req, res) => {
    const body = req.body as {
      messages?: ChatMessage[];
      lastSpeakerId?: string;
    };
    const active = listSanitizedAgents().filter((a) => a.active);
    const chosen = await chooseNextAutoAgent(
      active,
      Array.isArray(body?.messages) ? body.messages : [],
      body?.lastSpeakerId,
    );
    res.json({ nextAgentId: chosen?.id ?? null });
  });

  // Summarize room discussion for Boss
  app.post('/api/orchestrate/summarize', async (req, res) => {
    const body = req.body as { messages?: ChatMessage[] };
    try {
      const summary = await summarizeRoomDiscussion(Array.isArray(body?.messages) ? body.messages : []);
      res.json({ summary });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Gagal membuat ringkasan diskusi.',
      });
    }
  });

  // Vite dev middleware or static production serving
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kamar Komando server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
