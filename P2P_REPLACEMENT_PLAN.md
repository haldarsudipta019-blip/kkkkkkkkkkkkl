# PhantomChat P2P File-Transfer Tunnel Replacement Plan

**Status:** Planning only — no source files edited yet.
**Date:** Sun Oct 18 2026
**Repository:** `https://github.com/haldarsudipta019-blip/Phantom-Chat-.git`
**Branch:** `main`

---

## 1. Verified Current Architecture and Exact Cause of HTTP 405

### Production backend (Cloudflare Pages)
- No `wrangler.toml` exists. Cloudflare Pages uses zero-config deployment.
- Bindings declared in `functions/_middleware.ts`: `DB: D1Database`, `ROOM_KV: KVNamespace`. These must be configured in the Cloudflare Pages dashboard (Settings → Functions → Bindings).
- Two backends coexist in the repo:
  1. `server.ts` — Express/Node.js legacy backend (used by Docker/self-hosted only).
  2. `functions/api/` — Cloudflare Pages Functions (used by production Cloudflare Pages deployment).
- No deployment path is confirmed (no `wrangler.toml`, no CI config found).

### Room create/join APIs (verified in Cloudflare Functions)
| Route | File | Method | Storage | Key config fields |
|-------|------|--------|---------|-------------------|
| `POST /api/room/create` | `functions/api/room/create.ts` | POST | ROOM_KV `room:{code}` + D1 `rooms` | `participants[]`, `creatorDna`, `roomType`, `maxPeers`, `roomEndsAt`, `status`, `createdAt` |
| `POST /api/database/room/join` | `functions/api/database/room/join.ts` | POST | ROOM_KV + D1 | adds `requesterDna` to `participants[]` |
| `GET /api/database/room/:code` | `functions/api/database/room/[code].ts` | GET | ROOM_KV + D1 | returns room config |
| `GET /api/rooms/messages/:roomCode` | `functions/api/rooms/messages/[roomCode].ts` | GET | ROOM_KV + D1 | individual message keys |
| `GET /api/rooms/stream/:roomCode` | `functions/api/rooms/stream/[roomCode].ts` | GET (SSE) | ROOM_KV + D1 | message list |

### Current P2P entry points (inventory)

**Legacy Express (`server.ts`) — not used in production Cloudflare Pages:**
- `POST /api/rooms/p2p-signal/:roomCode` (line 1306)
- `GET /api/rooms/p2p-signals/:roomCode` (line 1399) — note: plural "signals", different path from POST
- `DELETE /api/rooms/p2p-signal/:roomCode/:signalId` (line 1425)
- In-memory `p2pSignals` Map (line 989)

**Cloudflare Functions (production):**
- `functions/api/rooms/[roomCode]/signals.ts` — POST/GET/DELETE/OPTIONS at `/api/rooms/{roomCode}/signals` (created in prior fix)

**Client (`src/App.tsx`):**
- Imports `sendP2PSignal`, `subscribeP2PSignals`, `clearP2PSignal` from `./utils/realtimeDb` (lines 50-52)
- Imports `P2PTransferManager` from `./utils/webrtc` (line 55)
- State: `p2pTransferState`, `incomingP2POffer`, `p2pManagerRef`, `processedP2PSignalsRef`, `lastP2PFileRef` (lines 1073-1095)
- Signal subscription `useEffect` (lines 1097-1270)
- `handleP2PFileSelected` sender flow (lines 1306-1487)
- `handleAcceptP2POffer` / `handleDeclineP2POffer` (lines 1272-1302)
- `handleRetryP2P`, `handleCancelP2P` (lines 1489-1507)

**Client (`src/utils/realtimeDb.ts`):**
- `sendP2PSignal` (lines 527-590)
- `subscribeP2PSignals` (lines 597-675)
- `clearP2PSignal` (lines 681-698)

**Client (`src/utils/webrtc.ts`):**
- `P2PTransferManager` class — full WebRTC manager with `initSender`, `initReceiver`, `sendFile`, `requestFilePermission`, `verifyDirectConnectivity`

### Exact cause of HTTP 405
The client originally called:
- `POST /api/rooms/p2p-signal/:roomCode`
- `GET /api/rooms/p2p-signals/:roomCode` (note: plural "signals", different from POST path)
- `DELETE /api/rooms/p2p-signal/:roomCode/:signalId`

**No Cloudflare Pages Function file existed at any of these paths.** The request fell through to the SPA fallback (`public/_redirects: /* /index.html 200`). `index.html` only serves `GET`, so a `POST` received **405 Method Not Allowed**.

The current `signals.ts` at `/api/rooms/{roomCode}/signals` fixes the route/method mismatch for Cloudflare Functions. `server.ts` legacy Express routes remain but are not used in production.

### Can safe room membership be verified server-side today?
**Partially, but with a critical gap.**

The room config stored in ROOM_KV (`room:{code}`) and D1 `rooms` table includes `participants[]` and `creatorDna`. The current `signals.ts` `validateRoomForP2P()` checks that `senderDna` and `recipientDna` are in `participants[]` + `creatorDna`.

**However**, the client supplies `senderDna` and `recipientDna` in the request body. There is **no server-issued capability token**. The server trusts client-supplied DNA to identify the sender. Anyone who knows a room code and can guess a participant's DNA could send signals as that participant.

**Security prerequisite:** The room join/auth flow (`/api/database/room/join` or `/api/room/create`) must issue a short-lived, server-verifiable capability (signed JWT or signed capability token bound to room code + participant DNA + expiry). The signaling route must validate this capability before accepting or returning signals. Device DNA or room code alone must not be treated as proof of authorization.

---

## 2. Proposed End-to-End Operating Flow

### Phase A: Room establishment (existing flow, unchanged)
1. Peer A creates a private 1-on-1 room via `POST /api/room/create`. Room config stored with `participants: [creatorDna]`, `maxPeers: 2`, `roomType: "private"`, `roomEndsAt`.
2. Peer B joins via `POST /api/database/room/join`. `participants` becomes `[creatorDna, peerBDna]`. Server returns room config to both peers.
3. Both clients confirm the room is 1-on-1 private (`roomType !== "group"`, `roomCode !== "global-lobby"`, `maxPeers <= 2`, `participants.length === 2`). UI enables the P2P file-transfer button only after server confirmation.

### Phase B: Capability issuance (NEW — security prerequisite)
4. When Peer A or Peer B joins, the room join API returns a short-lived capability token (e.g., signed JWT) bound to:
   - `roomCode`
   - `participantDna`
   - `expiresAt` (room end time or shorter)
   - `role`: "participant"
   - The token is signed with a server secret (`ADMIN_MASTER_KEY` or a new `P2P_SIGNALING_SECRET` binding).
5. Client stores the capability in memory (not localStorage) and includes it in every signaling request as `Authorization: Bearer <token>` or `X-P2P-Capability` header.

### Phase C: File offer (sender side)
6. Sender selects a file. Client computes file name, size, MIME type. Generates random `transferId`.
7. Client sends `POST /api/rooms/{roomCode}/signals` with:
   - Header: `X-P2P-Capability: <sender capability token>`
   - Body: `{ transferId, senderDna, recipientDna, type: "file-offer", payload: { fileName, fileSize, fileType, mimeType } }`
8. Server validates capability, room is active 1-on-1 private, sender is participant, recipient is the other participant. Stores signal. Returns `signalId`.
9. Receiver's poller (or SSE) receives the file-offer signal. UI shows accept/decline prompt.

### Phase D: Accept/decline
10. **Decline:** Receiver sends `POST /api/rooms/{roomCode}/signals` with `type: "file-response"`, `payload: { transferId, accepted: false }`. Server stores signal. Sender's poller sees the decline. Transfer ends. No peer connection created.
11. **Accept:** Receiver sends `POST /api/rooms/{roomCode}/signals` with `type: "file-response"`, `payload: { transferId, accepted: true }`. Receiver initializes `RTCPeerConnection`, creates SDP answer, sends via signaling route.

### Phase E: WebRTC signaling exchange (all via single route)
12. Sender creates `RTCPeerConnection` with STUN servers, creates `RTCDataChannel` (ordered, reliable), generates SDP offer.
13. Sender sends `POST /api/rooms/{roomCode}/signals` with `type: "offer"`, `payload: { sdp: {...} }`.
14. Receiver polls, receives offer, calls `setRemoteDescription`, creates answer, sends `POST .../signals` with `type: "answer"`, `payload: { sdp: {...} }`.
15. Both peers trickle `type: "candidate"` signals through the same route as ICE candidates are gathered.
16. DataChannel opens. File transfer begins directly peer-to-peer.

### Phase F: File transfer (DataChannel only — never server)
17. Sender reads file in bounded 16 KB chunks (via `File.slice()`), sends each as `ArrayBuffer` over the DataChannel.
18. Backpressure: sender waits for `bufferedAmountLow` before sending next chunk. Never reads entire file into memory.
19. Receiver accumulates chunks, validates byte count against declared `fileSize`, reassembles `Blob`/`File`.
20. Receiver computes SHA-256 digest if practical, compares with sender's digest (sent via signaling or computed locally).
21. Receiver offers browser download or preview.

### Phase G: Completion and cleanup
22. On completion: sender sends `type: "transfer-complete"` signal. Both peers close DataChannel and RTCPeerConnection. Client clears transfer state.
23. On decline/cancel/timeout/disconnect: sender sends `type: "transfer-cancel"` signal. Both peers close connections. Server marks related signals processed/expired.
24. Server-side signaling records expire after TTL (default 60 seconds). Expired signals are filtered out on reads.

---

## 3. Exact Files/Routes/Rules/Bindings/Migrations to Add, Change, or Remove

### A. New files to create

| File | Purpose |
|------|---------|
| `functions/api/p2p/capability.ts` | POST endpoint to issue short-lived signaling capability tokens (signed JWT) bound to room + participant. Called during room join or as a separate step after join. |
| `src/utils/p2pCapability.ts` | Client helper: obtain, store, and attach capability token to signaling requests; parse and validate token expiry. |
| `src/utils/p2pTunnel.ts` | New client-side P2P tunnel orchestrator: manages transfer state machine, coordinates `P2PTransferManager`, sends/receives signals via the single route, handles accept/decline/cancel/complete. |
| `P2P_REPLACEMENT_PLAN.md` | This plan (already created). |

### B. Files to modify

| File | Change |
|------|--------|
| `functions/api/rooms/[roomCode]/signals.ts` | Replace existing implementation. Add capability-token validation (`X-P2P-Capability` header). Add signal types: `file-offer`, `file-response`, `transfer-complete`, `transfer-cancel`. Keep `offer`, `answer`, `candidate`. Reject file bytes. Return 405 with accurate `Allow` header for unsupported methods. |
| `src/utils/realtimeDb.ts` | Remove `sendP2PSignal`, `subscribeP2PSignals`, `clearP2PSignal` (old P2P signaling helpers). Preserve all non-P2P functions (room messages, transmissions, pro license, etc.). |
| `src/App.tsx` | Remove imports of old P2P signaling helpers and `P2PTransferManager`. Import new `p2pTunnel` orchestrator. Replace `handleP2PFileSelected`, `handleAcceptP2POffer`, `handleDeclineP2POffer`, `handleCancelP2P`, `handleRetryP2P` with tunnel API calls. Remove `processedP2PSignalsRef`, `lastP2PFileRef`. Keep `p2pTransferState` and `incomingP2POffer` UI state (or fold into tunnel). |
| `src/utils/webrtc.ts` | Keep `P2PTransferManager` class (used by new tunnel). No changes required unless bugs found. |
| `functions/_middleware.ts` | Add `P2P_SIGNALING_SECRET?: string` to `Env` interface (optional; falls back to `ADMIN_MASTER_KEY`). Add helper to verify capability tokens. |

### C. Files/routes to remove (P2P-only, obsolete)

| File/endpoint | Reason |
|---------------|--------|
| `server.ts` lines 1302-1430 (P2P signaling block) | Legacy Express P2P endpoints. Not used in production Cloudflare Pages, but should be removed to avoid confusion and duplicate attack surface. **Do not remove any other `server.ts` code.** |
| `functions/api/rooms/[roomCode]/signals.ts` (current version) | Will be replaced by new version with capability validation. |
| `src/utils/realtimeDb.ts` P2P signaling functions | Old transport. Replaced by `p2pTunnel.ts`. |
| `src/App.tsx` P2P signal subscription + manual signal handling | Replaced by tunnel orchestrator. |

### D. Database migration (D1)

New table `p2p_signals` (already created in current `signals.ts` via `CREATE TABLE IF NOT EXISTS`, but formalize):

```sql
CREATE TABLE IF NOT EXISTS p2p_signals (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  transfer_id TEXT NOT NULL,
  sender_dna TEXT NOT NULL,
  recipient_dna TEXT NOT NULL,
  signal_type TEXT NOT NULL CHECK(signal_type IN ('offer','answer','candidate','file-offer','file-response','transfer-complete','transfer-cancel')),
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  processed INTEGER NOT NULL DEFAULT 0,
  sequence INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_p2p_signals_room_seq ON p2p_signals(room_code, sequence);
CREATE INDEX IF NOT EXISTS idx_p2p_signals_expires ON p2p_signals(expires_at);
```

No customer data is migrated or cleared. No Firebase RTDB rules are changed.

### E. Cloudflare Pages configuration (dashboard, not repo)

| Binding | Type | Name | Required |
|---------|------|------|----------|
| `DB` | D1 Database | `DB` | Yes (signal storage) |
| `ROOM_KV` | KV Namespace | `ROOM_KV` | Yes (room config lookup) |
| `P2P_SIGNALING_SECRET` | Secret (encrypted) | `P2P_SIGNALING_SECRET` | Yes (signing capability tokens; fallback to `ADMIN_MASTER_KEY`) |
| `ADMIN_MASTER_KEY` | Secret (encrypted) | `ADMIN_MASTER_KEY` | Already exists; used as fallback signing secret |

No `wrangler.toml` will be added (zero-config Pages deployment).

---

## 4. Security Prerequisites or Blocker

### Blocker: No server-issued capability in current room join flow
The current room join API (`/api/database/room/join`) returns room config but no signed capability token. The signaling route currently trusts client-supplied `senderDna`/`recipientDna`.

**This must be fixed before the P2P replacement is considered secure.** The plan requires:
1. A new capability-issuance endpoint (`POST /api/p2p/capability`) that returns a signed token bound to `roomCode + participantDna + expiresAt`.
2. The room join/create APIs to return or trigger capability issuance.
3. The signaling route to verify the token before processing any signal.

If this capability layer cannot be implemented (e.g., no signing secret available in Cloudflare Pages), the secure P2P replacement **cannot proceed** as specified. Client-supplied DNA alone is insufficient.

### Other security constraints
- **Never log:** SDP contents, ICE candidates, file contents, message plaintext, capability tokens.
- **Never make signaling public:** No broad Firebase/Cloudflare read-write permissions. Signaling is restricted to room participants with valid capabilities.
- **No file bytes through signaling:** Maximum payload 64 KB. File bytes travel only over `RTCDataChannel` directly between peers.
- **No silent relay fallback:** If direct ICE connectivity fails, the UI reports "network may require TURN" — no server upload fallback.
- **D1 `rooms` table already exists** (created by `room/create.ts` and `database/room.ts` via `CREATE TABLE IF NOT EXISTS`). No new D1 table migration required beyond `p2p_signals` (auto-created).

---

## 5. Test Plan

Tests use two independent browsers/devices (Peer A and Peer B). All tests run against the deployed Cloudflare Pages URL (or local dev equivalent).

### Connectivity and capability
| # | Test | Expected result |
|---|------|-----------------|
| T1 | Peer A creates private 1-on-1 room; Peer B joins | Both receive room config with `participants: [A, B]`, `maxPeers: 2`, `roomType: "private"` |
| T2 | Peer A requests capability token | Server returns signed JWT bound to room + Peer A DNA |
| T3 | Peer A requests capability for room they are not in | Server returns 403 |
| T4 | Peer A sends signal with expired/invalid capability | Server returns 401/403 |

### Offer/answer/ICE and DataChannel
| # | Test | Expected result |
|---|------|-----------------|
| T5 | Peer A sends file-offer; Peer B polls and receives it | Peer B sees accept/decline prompt with file metadata |
| T6 | Peer B accepts; SDP offer/answer exchanged | DataChannel opens on both peers |
| T7 | ICE candidates exchanged via signaling route | Connection state becomes "connected" |
| T8 | Direct ICE candidate pair verified | UI labels connection "direct" only when selected pair is host/srflx/prflx (not relay) |

### File transfer
| # | Test | Expected result |
|---|------|-----------------|
| T9 | Small file (e.g., 10 KB text) transferred | Receiver gets complete file; byte count matches; download offered |
| T10 | Larger file (e.g., 2 MB) with bounded memory | Sender does not read entire file into memory; backpressure respected; progress bar updates |
| T11 | SHA-256 digest verified (if implemented) | Digest matches between sender and receiver |

### Accept/decline/cancel/timeout
| # | Test | Expected result |
|---|------|-----------------|
| T12 | Peer B declines file-offer | Sender sees "declined"; no peer connection created |
| T13 | Peer A cancels before acceptance | Both peers see "cancelled"; connections closed |
| T14 | Transfer timeout (no answer within window) | Both peers see "timed out" |
| T15 | Peer disconnects mid-transfer | Both peers see "connection failed"; connections closed |
| T16 | Peer A retries after peer absent (peer joins later) | Sender can retry without leaving room |

### Security and rejection
| # | Test | Expected result |
|---|------|-----------------|
| T17 | Peer C (not in room) attempts to send signal | Server returns 403 |
| T18 | Group room (`roomType: "group"`) | Signaling rejected with 403 "restricted to 1-on-1" |
| T19 | Global Lobby room | Signaling rejected with 403 |
| T20 | Expired room | Signaling rejected with 404/410 |
| T21 | Duplicate signal IDs | Receiver processes each only once (deduplication) |
| T22 | File bytes in signaling payload | Server returns 400; no file bytes stored |

### No server storage of file bytes
| # | Test | Expected result |
|---|------|-----------------|
| T23 | Inspect ROOM_KV/D1 after transfer | No file bytes or media URLs in signaling records |
| T23b | Inspect server logs | No SDP, ICE, file contents, or plaintext logged |

### Build and type checks
| # | Test | Expected result |
|---|------|-----------------|
| T24 | `npm run build` | Completes without errors |
| T25 | `npx tsc --noEmit` (or `tsc --noEmit`) | No type errors |
| T26 | `npm run lint` | No lint errors |

---

## Deliverable status

This plan document is the only deliverable at this stage. **No source files have been edited.** Implementation proceeds only after this plan is approved.

Commit and push this plan to `https://github.com/haldarsudipta019-blip/Phantom-Chat-.git` on `main`.