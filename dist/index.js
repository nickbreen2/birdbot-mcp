#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { getDb } from './db.js';
import { synthesizeBriefing } from './synthesis.js';
const server = new Server({ name: 'birdbot', version: '0.1.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
        {
            name: 'get_briefing',
            description: 'Get a synthesized briefing of the current project state. Call this at the START of every session before doing anything else.',
            inputSchema: {
                type: 'object',
                properties: {
                    project: {
                        type: 'string',
                        description: 'Project name. Use the repo or folder name (e.g. "birdbot-cloud"). Defaults to "default".'
                    }
                }
            }
        },
        {
            name: 'log_session_end',
            description: 'Log a summary of this session. Call this at the END of every session — what was built, what was decided, what is still open.',
            inputSchema: {
                type: 'object',
                properties: {
                    summary: {
                        type: 'string',
                        description: '2-3 sentences: what was built, what was decided, what is still open or blocked.'
                    },
                    project: {
                        type: 'string',
                        description: 'Project name. Must match the name used in get_briefing.'
                    }
                },
                required: ['summary']
            }
        },
        {
            name: 'log_decision',
            description: 'Log an architectural or technical decision with its reasoning. Call this whenever a significant choice is made about stack, architecture, or approach.',
            inputSchema: {
                type: 'object',
                properties: {
                    decision: {
                        type: 'string',
                        description: 'What was decided (e.g. "Using Supabase for auth instead of Clerk").'
                    },
                    reasoning: {
                        type: 'string',
                        description: 'Why this decision was made. The more context, the better future briefings will be.'
                    },
                    project: {
                        type: 'string',
                        description: 'Project name. Must match the name used in get_briefing.'
                    }
                },
                required: ['decision']
            }
        }
    ]
}));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const db = getDb();
    const { name, arguments: args } = request.params;
    const project = args?.project ?? 'default';
    if (name === 'get_briefing') {
        const sessions = db.prepare('SELECT summary, created_at FROM sessions WHERE project = ? ORDER BY created_at DESC LIMIT 10').all(project);
        const decisions = db.prepare('SELECT decision, reasoning, created_at FROM decisions WHERE project = ? ORDER BY created_at DESC').all(project);
        const briefing = await synthesizeBriefing(sessions, decisions, project);
        return { content: [{ type: 'text', text: briefing }] };
    }
    if (name === 'log_session_end') {
        const summary = args?.summary;
        if (!summary)
            throw new Error('summary is required');
        db.prepare('INSERT INTO sessions (project, summary) VALUES (?, ?)').run(project, summary);
        return { content: [{ type: 'text', text: `Session logged for project "${project}".` }] };
    }
    if (name === 'log_decision') {
        const decision = args?.decision;
        if (!decision)
            throw new Error('decision is required');
        const reasoning = args?.reasoning ?? null;
        db.prepare('INSERT INTO decisions (project, decision, reasoning) VALUES (?, ?, ?)').run(project, decision, reasoning);
        return { content: [{ type: 'text', text: `Decision logged for project "${project}".` }] };
    }
    throw new Error(`Unknown tool: ${name}`);
});
const transport = new StdioServerTransport();
await server.connect(transport);
