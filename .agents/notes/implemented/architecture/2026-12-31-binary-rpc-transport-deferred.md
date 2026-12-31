# Agent Note: Binary RPC transport and Blob results stay deferred

Status: implemented

English | [中文](2026-12-31-binary-rpc-transport-deferred.zh.md)

## Problem

Upstream dsh-v0.4.1-alpha.1 exposes binary Remote results and document preview content as `Blob` in the browser, built on a binary RPC transport that its gateway, connection multipart parsing, and Typert `Uint8Array` wire have carried since dsh-v0.1.7-alpha.1. QiLin's rewritten api/remotes, connection, and Typert layers never adopted that transport and still carry binary fields as base64 strings. Porting the upstream change alone would have no transport to stand on, and porting the whole transport adds wire capability without a product feature change.

## Decision

QiLin defers the binary RPC transport and the browser `Blob` result contract. Binary fields stay base64 strings in unary Remote results and in document preview content (`content.kind === 'bytes'` with a base64 `content.data` string), and consumers keep decoding the strings with existing helpers. The upstream Blob optimization and its dependent typert generator/protocol changes are not ported. The deferral is recorded in the alignment plan and risk register; a future binary transport project owns the gateway result encoding, connection multipart parsing, typert wire type, workspace-files binary reads, and the browser-facing `Blob` conversion together.

## Alternatives considered

**Port the whole binary RPC layer with this alignment.** It would touch gateway, connection, Typert, workspace-files, and every binary consumer with no current product feature or user-visible benefit, and the 0.4.1-alpha.1 change is only an optimization on top of that layer.

**Add a Blob decode adapter on top of base64 strings.** It would present a `Blob`-shaped API without changing the wire, hide the missing transport, and leave browser plugins believing they got upstream's contract.

**Leave the DSH-era expectation unstated.** DSH-era browser plugins that expect a `Uint8Array` or `Blob` from `workspaceFiles.readBytes` would fail without an explanation; the third-party compatibility note now states that QiLin returns a base64 string.

## Consequences

Browser plugins ported from DSH must decode base64 before using browser byte APIs, and document preview renderers keep `content.data` as the string they already handle. QiLin's binary wire contract remains base64 until a separate project adds the transport and its own upgrade guide. The alignment plan records the deferral and the exact affected surfaces so the follow-up starts from the gap rather than rediscovering it.
