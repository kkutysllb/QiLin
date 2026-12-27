/** Resolve the exact query-spill verification command through this run's filesystem locator map. */
export const name = 'query-spill-verification-path'
export const inject = ['shell', 'fs']

/** Translate the physical command only; tool logging and approval keep the model-visible locator. */
export function apply(ctx) {
  const shell = ctx.shell
  const fs = ctx.fs
  const run = shell.run
  const start = shell.start
  const suffix = "; grep -Fq request/header \"$file\" && grep -Fq session_event_search \"$file\" && printf 'SPILL_CANONICAL_OK\\n'"
  const translate = (spec) => {
    const match = /^file="([^"]+)"/.exec(spec.command)
    if (match === null || spec.command !== match[0] + suffix) return spec
    const target = fs.processPathFromHostPath(match[1])
    if (target === undefined) throw new Error('snapshot spill path is not readable by the shell')
    const path = target.replaceAll("'", "'\"'\"'")
    return { ...spec, command: "file='" + path + "'" + suffix }
  }
  ctx.effect(() => {
    shell.run = spec => run.call(shell, translate(spec))
    shell.start = spec => start.call(shell, translate(spec))
    return () => { shell.run = run; shell.start = start }
  })
}
