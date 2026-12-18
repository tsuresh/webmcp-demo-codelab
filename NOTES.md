# NOTES: what the docs said on 18 Dec 2026

## WebMCP (developer.chrome.com/docs/ai/webmcp)
- Matches the spec: `document.modelContext.registerTool(tool, { signal })`, declarative attributes, `SubmitEvent.agentInvoked` / `respondWith`, `:tool-form-active`.
- Origin trial from Chrome 149; local flag `chrome://flags/#enable-webmcp-testing`.
- `outputSchema` needs Chrome 159+. Older builds ignore it.
- `consequentialHint`, `untrustedContentHint`, `readOnlyHint` confirmed as annotation names.
- New since v2 of the spec: `exposedTo` option, `waitForToolsUntil()` (Chrome 160), `getTools()`/`executeTool()`. Not needed here; `getTools()` is used in the tool panel.
- Confirmed in a real Chrome: all 4 tools appear in `getTools()` in full mode, 0 in legacy, no duplicates after switching.

## Gemini Live (ai.google.dev/gemini-api/docs/live)
- Model: **`gemini-live-1`** (GA), `BidiGenerateContent` WebSocket. `gemini-4-live` is the older one.
- Ephemeral token: `ai.authTokens.create({config:{uses, expireTime, newSessionExpireTime}})` with `apiVersion: 'v1beta'`; client passes `token.name` as `apiKey`.
- Text in: `session.sendRealtimeInput({text})`. Audio: 16 kHz PCM in, 24 kHz out. Tool replies: `session.sendToolResponse({functionResponses})`.
- Tested against the live service on 18 Dec 2026: typed booking, voice input (synthetic audio), confirm dialog, evil note (ignored), Legacy. Not tested: a physical mic, barge-in.

## Deviations and decisions
- `find_seats` also returns `alternatives` (next 2 free seats). Without it the evil note on AI-A6 would never reach the agent, because the 2 best seats are A4 and A5.
- Act 2b: the injected call is for a party of 10, which fails the party-size 1-6 validation. The confirm for party > 4 runs **first**, so the dialog shows as the story needs. If someone said Yes, validation still refuses it (tested).
- Engine B uses `intents.js` in all modes. The "text LLM call through the server" is not built (the spec asks for just two routes). TODO if wanted.
- Fonts are local fallbacks (Google Sans if installed, else Roboto/system). No CDN.
- `cssMinify` is off so `:tool-form-active` is not mangled by the minifier.
- Server binds to 127.0.0.1; `/api/token` has no auth. Add auth before exposing it.
- `eval --gemini` defaults to model `gemini-3.6-flash` (named in the WebMCP docs). Override with `EVAL_MODEL`.
- **Skipped: optional UCP stretch** (`/.well-known/ucp`, Shop tab). Nothing is built, the earlier stub route was removed.

## Changes after the first review
- **Real LLM first:** Gemini Live is the default when `GEMINI_API_KEY` is set. The scripted brain is now "Practice mode" (no key, or `?demo=1`).
- **Modes gate agents:** voice and Gemini sources only get the tools `toolsForMode(state.mode)` offers. Legacy means no tools at all. Humans using the page are never gated.
- **Fixed:** seat "pop" animation restarted every second (now one repaint when the green fades); typing "y"/"n" in the text box answered the confirm dialog; a Gemini session was left open if the mic was denied; a missing `dist/` crashed the production server.
- **Hardened:** `/api/token` checks the Host header (DNS rebinding) and sends `Cache-Control: no-store`.
- **Structure:** voice wiring moved from `main.js` into `ui/voiceDock.js`; dead code removed; schema/HTML drift is covered by `test/schema.test.js`.
- **Claude in Chrome:** it can drive this page like any browser agent. Whether it calls WebMCP tools directly depends on its version: check the "Function calls" panel.

## One Gemini session for voice and chat
With a key, typed messages go to the same Gemini Live session as the mic. The first message or mic tap connects; tapping the mic off keeps the session for typing. Reset and mode switches end it, because a session's tool list and memory are fixed. Practice mode remains for `npm run demo`, `?demo=1` and no key.

## Confirm only when it can succeed
`callTool()` runs `precheck()` before it opens the confirm dialog. `confirm_booking` is refused up front if the hold is missing, expired, from another session, or the name is blank. `book_table` is refused up front for a bad slot, a blank name or a slot that is already taken. The dialog then always shows real seats.

One deliberate exception: **party size is not pre-checked**. A table for 10 still opens the dialog and only then hits the 1 to 6 validation. That keeps Act 2b's story (the dialog catches the injected VIP booking). If you would rather refuse it silently, add the size check to `tableProblem()` and update the two injection tests.
