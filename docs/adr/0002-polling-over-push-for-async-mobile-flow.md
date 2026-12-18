# 0002 - Use bounded polling for asynchronous mobile checkout flow

## Date
2026-11-12

## Status
Accepted

## Context
A mobile flow triggers an asynchronous backend operation whose final state arrives via message broker. Adding persistent WebSocket or push infrastructure solely for this step would increase client and infrastructure complexity beyond the current delivery scope.

## Decision
Expose a lightweight status endpoint queried by the mobile client with bounded polling (fixed interval, maximum attempt cap, and explicit timeout state) while preserving the asynchronous event-driven backend flow.

## Consequences
- Simpler delivery and predictable UX without new stateful gateway infrastructure.
- Tradeoff: higher request volume on the status endpoint and slightly higher perceived latency compared to push/SSE/WebSocket.
- Revisit with SSE or push notifications if traffic or wait-time SLA grows beyond the polling budget.
