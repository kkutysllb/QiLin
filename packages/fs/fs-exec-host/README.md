---
description: "Execution-host registry and byte-range host file views for explicit-hostId workspace file operations."
kind: "package-reference"
---

# @qilin-agent/fs-exec-host

English | [中文](README.zh.md)

## Summary

The execution-host registry (`ctx.execHosts`) declares the hosts a Session may target for workspace file operations, keeps the live per-Session binding that routes a Session at one host, and resolves each host to its file access. `ExecHostFileView` serves one host’s reads with text streaming decoded from byte-range windows, so a remote connection never holds a whole file, and `unavailableMessage` normalizes an unreachable host into one reportable message.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Declare hosts in config; each host carries a nonempty unique id and an absolute root directory. A composition with a remote transport attaches the host’s filesystem view at load; a host with no attachment resolves to the Host’s own filesystem rooted at its declared root. `workspaceFiles` reads the registry to authorize `hostId` targets and to open host file views; a client binds a live Session to a host to route its file operations at it. Bindings are live-session state and no durable record carries them.

```yaml
- name: '@qilin-agent/fs-exec-host'
  config:
    hosts:
      - id: build-1
        rootDir: /srv/build
```

The generated [configuration catalog](../../../docs/config-catalog.md) is the exhaustive source for every accepted field and its JSDoc.

-----

<a id="model-experience"></a>
## Model Experience

### Host authorization and availability failures

#### What the model sees

The workspace file service and the file previews it feed consume this package indirectly. The service reads this registry to authorize each operation's `hostId` and to open the host file views its previews stream from, so this package's decisions surface as user-visible failures rather than content: an undeclared or unbound host refuses the operation with `workspace-file/host-not-authorized`, and an unreachable one reports the normalized availability message in the preview's failure line. The registry, the live bindings, and the byte-range windows behind a streamed page stay internal; previews carry the same text and bytes a local read would.

#### Token effect

None; this package contributes no prompt section and appends no session event.

#### KV Cache effect

No direct invalidation; the named consumer owns any request-prefix changes.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Bindings are not durable** — a Session’s host binding lives in the registry’s memory and dies with it; a restarted Host loses the routing until the client binds again.
- **No transport is shipped** — this package owns identity, binding, and views. An SSH-backed transport is a composition that attaches a filesystem view per host; none ships here yet.
- **Text streaming reads by byte range only** — the view’s `streamText` never delegates to the host’s own streaming even when one exists, so a transport without `readByteRange` cannot serve previews through this view.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

-----
