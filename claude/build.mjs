// Makes public/workhub.mcpb, the add-on that people download in WorkHub. Run after a change in claude/ or in the tools: npm run build:claude
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
const here = import.meta.dirname, vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { TOOLS, INSTRUCTIONS, isChange } = await vite.ssrLoadModule('/src/data/assistant.js'); await vite.close()
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8')), nice = (n) => n[0].toUpperCase() + n.slice(1).replaceAll('_', ' ')
const tools = TOOLS.map(({ name, description, input_schema }) => ({ name, title: nice(name), description, inputSchema: input_schema, annotations: { title: nice(name), readOnlyHint: !isChange(name), destructiveHint: name === 'save_ad_spend' || name.startsWith('update_'), openWorldHint: false } }))
const out = mkdtempSync(join(tmpdir(), 'workhub-')); mkdirSync(join(out, 'server'))
writeFileSync(join(out, 'manifest.json'), JSON.stringify({ ...manifest, tools: tools.map(({ name, description }) => ({ name, description })) }, null, 2))
writeFileSync(join(out, 'server/tools.json'), JSON.stringify({ version: manifest.version, instructions: INSTRUCTIONS, tools }))
copyFileSync(join(here, 'server/index.mjs'), join(out, 'server/index.mjs'))
execFileSync('npx', ['-y', '@anthropic-ai/mcpb@2.1.2', 'pack', out, join(here, '../public/workhub.mcpb')], { stdio: 'inherit' })
