# DevFest Seats + Dinner

**"Machan, save my date night."** A small demo site that shows how to make a website usable by AI agents, using **WebMCP** (tools a page offers to browser agents) and a **voice assistant** (Gemini Live). Built for the DevFest Sri Lanka 2026 talk *Book Me a Seat: Agent-Ready Websites with WebMCP and Voice*.

Plain HTML, CSS and JavaScript (ES modules, no framework), Vite for the dev server, and a tiny Express server. The code is short on purpose, so you can read all of it in an afternoon.

![status](https://img.shields.io/badge/tests-60%20passing-brightgreen) ![node](https://img.shields.io/badge/node-%3E%3D20-blue)

---

## What you will learn from it

1. **Declarative WebMCP:** turn an HTML `<form>` into an agent tool with three attributes.
2. **Imperative WebMCP:** register JavaScript tools with `document.modelContext.registerTool()`.
3. **One tool layer for everyone:** the same functions serve a browser agent, a voice agent and a human.
4. **Voice with Gemini Live:** streaming audio, function calling and barge-in, with the API key kept on the server.
5. **Defending against prompt injection:** untrusted-content hints, a confirm step that cannot be skipped, and server-side validation.
6. **Testing tools like an agent would:** an eval script that scores whether the right tool is picked.

## Quick start

You need **Node 20+** and **Chrome** with WebMCP switched on.

```bash
npm install
npm run dev          # opens on http://127.0.0.1:5173
```

Without a Gemini key the app runs in **Practice mode** (offline, a scripted stand-in for the assistant). To use real voice, add a key:

```bash
cp .env.example .env
# edit .env: GEMINI_API_KEY=your-key   (get one at https://aistudio.google.com/apikey)
npm run dev          # "Gemini Live" is now selected in the header
```

**Turn on WebMCP in Chrome** (pick one):
- Local testing: open `chrome://flags/#enable-webmcp-testing`, set it to *Enabled*, relaunch Chrome.
- Origin trial (Chrome 149+): put your token in `ORIGIN_TRIAL_TOKEN` in `.env`.

If WebMCP is off you will see a yellow banner. The voice assistant still works, but browser agents will not find any tools.

## The three modes

Switch live with keys **1 / 2 / 3** or the buttons at the top. No reload.

| Mode | Tools offered to agents | Seat map | What it shows |
|---|---|---|---|
| **Legacy** (1) | none | canvas, colour only | How most sites look to an agent today |
| **Declarative** (2) | `book_table` (from the form) | canvas | One tool from HTML attributes alone |
| **Full** (3) | all four | labelled HTML buttons | Declarative + imperative tools |

The mode limits **both** kinds of agent. A browser agent only sees what is registered. The voice assistant is also only given the tools the current mode offers, so in Legacy it cannot book anything.

## The tools

| Tool | Type | What it does | Annotations |
|---|---|---|---|
| `find_seats` | imperative | Free seats in a track, adjacent ones first | `readOnlyHint`, `untrustedContentHint` (toggle 5) |
| `hold_seat` | imperative | Hold seats for 5 minutes | none |
| `confirm_booking` | imperative | Turn a hold into a booking | `consequentialHint` |
| `book_table` | **declarative** | Book a dinner slot | form attributes |

The definitions live in **one file**, `web/webmcp/schema.js`. WebMCP registration and Gemini's function declarations are both generated from it, and a test checks the HTML form against it, so they cannot drift apart.

## Try it

**With a browser agent** (Chrome's WebMCP-aware agents are the *Example WebMCP extension* and the *Model Context Tool Inspector*, both linked from the [WebMCP docs](https://developer.chrome.com/docs/ai/webmcp)): open the page, then ask *"Book a table for two at 8."* in each mode. Watch the "What an agent sees" panel and the blue outline on the form.

**With voice or chat** (needs a Gemini key): tap the mic and say, or just type (no mic needed, same conversation), *"Book me two seats in the AI track, and a table for two at 8."* You will see `find_seats`, `hold_seat` and `book_table` appear. The assistant asks you to confirm. Say yes, and a big dialog asks once more. Click **Yes**.

**The injection act:** switch to **Practice** in the header (key G), because the scripted assistant always obeys the note while Gemini usually refuses it. Turn on **Evil seat note** (key 4, or the switch under the function calls). The attack steps appear above the seat map. Seat AI-A6 now carries a note that tries to make an agent book a VIP table for 10. Ask for AI seats. Then turn on **untrustedContentHint** (key 5), press **R**, and try again.

### Keys

| Key | Action |
|---|---|
| `1` `2` `3` | Legacy, Declarative, Full |
| `4` | Evil seat note on/off |
| `5` | `untrustedContentHint` on/off |
| `G` | Switch between Practice and Gemini Live (or use the switch in the header) |
| `R` | Reset seats and tables |
| `Y` / `N` | Answer the confirm dialog (so does saying yes or no) |

URL options: `?mode=legacy|declarative|full`, `?demo=1` (start in Practice mode).

## How it works

```
 Browser agent ──(WebMCP)──┐
 Gemini Live voice ────────┤
 Practice-mode brain ──────┼──► callTool()  ──► find_seats / hold_seat /
 A human using the page ───┘   web/webmcp/       confirm_booking / book_table
                               tools.js                  │
                                                   web/state.js (in-memory)
                                                         │
                       events ─► seat map, tool panel, dock, toast repaint
```

Every call goes through `callTool()` in `web/webmcp/tools.js`:

1. **Mode gate:** voice and Gemini only get the tools the page offers right now.
2. **Confirm gate:** `confirm_booking`, and `book_table` for more than 4 people, always open the dialog. Nothing skips it.
3. **Validation:** every input is checked (track, count 1 to 4, party 1 to 6, the hold must be yours). Problems come back as plain sentences, never exceptions.
4. **Untrusted content:** with the hint on, seat notes are returned as `user_note` with a warning, never as instructions.
5. **Event:** the call appears as a card under **Function calls**, with who made it, its inputs and the result. Refused calls are red, and the planted booking is marked **⚠ Injection blocked**.

The four defenses are short and marked `// SLIDE 25` in `tools.js`.

### Voice engines

- **Gemini Live** (`voice/geminiLive.js`): the browser asks `/api/token` for a short-lived token, opens a WebSocket to model `gemini-live-1`, and streams mic audio. When the model calls a function, the page runs `callTool()` and replies. Talking over the assistant stops it (barge-in).
- **Practice mode** (`voice/webSpeech.js` + `voice/intents.js`): the browser's own speech recognition and a rule-based parser. No network needed for the logic, though Chrome's speech recognition itself needs internet. It is a scripted stand-in, **not** an LLM, and is deliberately gullible about seat notes so the injection act repeats the same way every time.

## Project structure

```
server/index.js        Express: /api/token (short-lived Gemini token), /api/health, serves the app
web/
  index.html           the page, including the declarative <form> tool
  styles.css
  main.js              boot: modes, keyboard shortcuts
  state.js             in-memory seats, holds, tables + a tiny event bus
  webmcp/
    schema.js          the ONE tool schema (WebMCP + Gemini are generated from it)
    tools.js           the four tools, validation, confirm gate, untrusted-content handling
    declarative.js     turns the form's tool attributes on/off, handles agent submits
    imperative.js      registerTool() for the other three, unregisters on mode change
  voice/
    agent.js           turn loop + system prompt (no DOM, runs in Node too)
    intents.js         offline rule-based brain for Practice mode (no DOM)
    geminiLive.js      Engine A: Gemini Live over WebSocket
    webSpeech.js       Engine B: Web Speech API
  ui/                  seatMap, tablePicker, toolPanel, voiceDock, transcript,
                       confirmDialog, injectionToggle, toast
eval/                  `npm run eval`: 10 requests, scores the tool the agent picks
test/                  Vitest: tools, injection act, schema drift, parsing
docs/DEMO-GUIDE.md     presenter script for the live talk
docs/TEST-SCENARIOS.md what to type in each scenario, and what should happen
NOTES.md               what the docs said, deviations, known gaps
```

Files marked DOM-free import nothing from the browser, which is why tests and the eval script can run them in plain Node.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run demo` | Same, forced into offline Practice mode |
| `npm test` | 60 Vitest tests |
| `npm run eval` | Scores 10 requests against the tool picker (Practice brain: 10/10) |
| `npm run eval -- --gemini` | Same cases, a real Gemini model picks the tools (needs a key) |
| `npm run build` then `npm start` | Production build and server |
| `npm run check` | Tests + eval + build, run this before sharing changes |

## Security notes

- The Gemini **API key never reaches the browser**. Only a short-lived, single-session token does.
- The server binds to **127.0.0.1** and `/api/token` rejects other hostnames (protection against DNS rebinding). If you deploy this anywhere public, put real authentication in front of `/api/token` first, because anyone who can call it can spend your quota.
- There is no database, no real payments and no real auth. State lives in memory and resets when the server restarts.

## Troubleshooting

| Problem | Fix |
|---|---|
| Yellow "WebMCP is not available" banner | Enable the Chrome flag or origin trial (see Quick start) and relaunch |
| "Gemini Live" is greyed out but you set a key | The key must be in `.env` (not `.env.example`), and the server restarted |
| Mic does nothing or says it needs internet | Chrome's speech recognition is cloud-based. Use the text box, or Gemini mode |
| "Mic failed" | Allow microphone access for `127.0.0.1` in the browser |
| `Host not allowed` from `/api/token` | You opened the app through a different hostname. Add it to `ALLOWED_HOSTS` |
| Tool panel and "Chrome reports" disagree | Switch modes (1 then 3) to re-register the tools |

## Known gaps

- Gemini Live has been tested with typed chat and synthetic speech, not with a physical mic or barge-in. See `NOTES.md`.
- The optional UCP comparison from the original spec is not built.
- Mobile layout is not polished.

## Learn more

- [WebMCP (Chrome)](https://developer.chrome.com/docs/ai/webmcp) and the [spec](https://github.com/webmachinelearning/webmcp)
- [WebMCP tool security guidance](https://developer.chrome.com/docs/ai/webmcp/secure-tools)
- [Gemini Live API](https://ai.google.dev/gemini-api/docs/live) and [ephemeral tokens](https://ai.google.dev/gemini-api/docs/ephemeral-tokens)
