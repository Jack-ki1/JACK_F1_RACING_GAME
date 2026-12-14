# Jack Race Multiplayer & Live Competition Architecture (P3-8)

## Status
**Design Document (Not Implemented in Runtime)** — Captures architecture trade-offs, infrastructure sizing, bandwidth math, and the recommended MVP scope for Jack Race head-to-head multiplayer.

---

## 1. Option Comparison

| Dimension | Option A: Server-Authoritative Snapshot Interpolation (Recommended MVP) | Option B: Deterministic Lockstep / Rollback Netcode |
|---|---|---|
| **Determinism Requirement** | Client inputs are sent to the host/room server (`120 Hz` physics on authority). Remote clients interpolate state snapshots (`20–30 Hz`). Zero strict cross-platform floating-point determinism required. | Requires bit-identical physics execution across every peer browser/CPU/JS engine. |
| **JS Float Caveat** | Safe. Clients never diverge permanently; authority snapshots gently reconcile position/heading/lap progression. | **Critical Risk:** Jack Race uses JS `Math.sin`, `Math.cos`, `Math.pow`, and `Math.sqrt` inside vehicle tire/aero solvers (`src/simulation/Rng.ts` documents cross-engine ULP drift). Chrome V8 (x64) vs Safari JavaScriptCore (ARM64) will desync on multi-lap stints without full fixed-point math rewrites. |
| **Input Latency & Feel** | Local player runs full client-side prediction at 120 Hz (`0 ms` steering lag); opponent ghosts smoothly interpolate `~65–100 ms` behind server state. | Good for 1v1 on stable connections, but multi-car pack racing (6–11 cars) triggers expensive full-frame rollbacks (`> 3 ms/tick` CPU budget). |
| **Cheating & Timing Fairness** | Server/authority validates sector crossings and physics speed bounds cleanly. | Peer-only trust allows trivial memory modification without post-race validation. |
| **Implementation Effort** | **Low–Medium** (reuses existing `HudTelemetry` / `ReplayFrame` state layout). | **Very High** (fixed-point physics rewrite + state serialization/rollback snapshot ring buffer). |

---

## 2. Signaling & Room Flow (6-Character Code over `/api/signal`)

For peer-hosted or lightweight relay sessions, Jack Race already uses 6-character alphanumeric room codes (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`) compatible with couch/TV pairing (`/pad`):

```
Host Browser (TV/PC)            /api/signal Relay             Guest / Lobby Browser
        |                               |                               |
        |--- POST {room, offer} ------->|                               |
        |                               |<-- GET ?room=XYZ123&since=0 --|
        |                               |--- 200 [offer] -------------->|
        |                               |<-- POST {room, answer, ice} --|
        |<-- GET ?room=XYZ123&since=1 --|                               |
        |--- 200 [answer, ice] -------->|                               |
        |                                                               |
        |<========== WebRTC DataChannel (ordered:false, 20-30 Hz) =====>|
```

---

## 3. Bandwidth Budget (20 Hz Snapshot Rate)

Per snapshot frame per car (`36 bytes` packed binary / `~95 bytes` compact JSON):
- `carId` (1 byte), `s` (4 bytes), `x/y/z` (12 bytes), `yaw/pitch/roll` (6 bytes quantized), `speedMs` (2 bytes), `steer` (1 byte), `flags` (drs/ers/brake/throttle bitmask, 1 byte), `lap/pos` (2 bytes), `seq/simMs` (4 bytes).

For **4 players @ 20 Hz** + **60 Hz client input packets** (`16 bytes/pkt`):
- **Downstream per player**: `4 cars * 36 B * 20 Hz` = `~2.88 KB/s` binary payload (`~7.6 KB/s` uncompressed JSON + framing) — well within mobile 4G/Wi-Fi envelopes.
- **Upstream per client**: `~1.0 KB/s` (inputs + keepalive pings).

---

## 4. Hosting Options & Estimated Monthly Costs

| Architecture Tier | Transport / Runtime | Estimated Cost (Hobby -> Small Scale) | Operational Notes |
|---|---|---|---|
| **Tier 1: Peer Host + Vercel Signaling** *(Lowest cost MVP)* | WebRTC DataChannels (`ordered: false, maxRetransmits: 0`) + existing `/api/signal` serverless relay | **$0 – $20 / mo** (Vercel Hobby/Pro + free Google/Cloudflare STUN; TURN adds ~$5–$15/mo for strict NATs) | Zero persistent server state; host disconnects end session unless host migration is implemented. |
| **Tier 2: Cloudflare Durable Objects WebSocket Room** | Single-threaded stateful room per 6-char code at edge | **$5 – $25 / mo** (Cloudflare Workers Paid plan + light WebSocket message volume) | Clean WebSocket fan-out, solves symmetric NAT traversal, enforces room authority and lap timers cleanly. |
| **Tier 3: Dedicated Node/TS Authority (Fly.io / Railway)** | Authoritative 120 Hz / 30 Hz TypeScript simulation loop in container | **$10 – $35 / mo** (2–4 shared-CPU VMs across US/EU regions) | Can run true shared `SimulationSession` server-side across regions. |

---

## 5. MVP Scope Recommendation

1. **Format**: **2–4 players**, single track selection (Monza `it-1922`), 3 or 5 laps, collision ghosting on start/pit exit (`0.8s`) to avoid T1 pileups.
2. **Netcode**: **Option A (Host-Authoritative / Edge-Room Snapshot Interpolation)** at **20 Hz** snapshots + local client prediction. Do not attempt Rollback netcode across heterogeneous browser JS runtimes.
3. **Fallback**: If a peer loses connection (`> 2,500 ms` heartbeat miss), convert their car seamlessly to an AI `RivalDriverController` pacemaker so the remaining racers finish uninterrupted.
