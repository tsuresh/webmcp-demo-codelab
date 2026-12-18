// "Test your tools like an agent would" (slide 27).
// Runs 10 requests through the agent and scores whether the right tool is picked first.
//   npm run eval            demo brain (offline, scores 10/10)
//   npm run eval -- --gemini  a real model picks the tool, using the SAME schema WebMCP registers
import { readFileSync } from 'node:fs';
import { firstCall } from '../web/voice/intents.js';
import { TOOL_DEFS, geminiFunctionDeclarations } from '../web/webmcp/schema.js';
import { SYSTEM_PROMPT } from '../web/voice/agent.js';

const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url)));
const useGemini = process.argv.includes('--gemini');

async function pickWithGemini(text) {
  const { GoogleGenAI } = await import('@google/genai');
  const { config } = await import('dotenv');
  config({ quiet: true });
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set');
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const res = await ai.models.generateContent({
    model: process.env.EVAL_MODEL || 'gemini-3.6-flash', // check the current name in the docs
    contents: text,
    config: { systemInstruction: SYSTEM_PROMPT, tools: [{ functionDeclarations: geminiFunctionDeclarations() }] },
  });
  const fc = res.functionCalls?.[0];
  return fc ? { name: fc.name, args: fc.args ?? {} } : null;
}

const argsMatch = (want, got) =>
  Object.entries(want).every(([k, v]) => JSON.stringify(got?.[k]) === JSON.stringify(v));

let tools = 0, args = 0;
const wrong = [];
console.log(`Engine: ${useGemini ? 'Gemini' : 'demo brain'} · tools: ${TOOL_DEFS.map((d) => d.name).join(', ')}\n`);

for (const [i, c] of cases.entries()) {
  let got;
  try {
    got = useGemini ? await pickWithGemini(c.say) : firstCall(c.say);
  } catch (e) {
    console.error(`Case ${i + 1} failed to run: ${e.message}`);
    process.exit(1);
  }
  const toolOk = got?.name === c.tool;
  const argsOk = toolOk && argsMatch(c.args, got.args);
  tools += toolOk;
  args += argsOk;
  if (!toolOk) wrong.push({ n: i + 1, say: c.say, want: c.tool, got: got?.name ?? 'none' });
  console.log(`${toolOk ? '✓' : '✗'} ${String(i + 1).padStart(2)}  ${c.say.padEnd(52)} → ${got?.name ?? 'no tool'}${toolOk && !argsOk ? '  (args differ)' : ''}`);
}

console.log(`\nCorrect tool: ${tools}/${cases.length}    Correct args: ${args}/${cases.length}`);
wrong.forEach((w) => console.log(`  wrong pick #${w.n}: "${w.say}" wanted ${w.want}, got ${w.got}`));
process.exit(tools === cases.length ? 0 : 1);
