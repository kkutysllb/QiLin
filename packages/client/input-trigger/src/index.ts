/**
 * Input trigger engine, node half. Pure UI-adjacent plugin: the empty apply
 * exists so the plugin appears in the host cordis.yml / Loader; the browser
 * half ships via exports["./client"], discovered through the package.json
 * qilin.client declaration.
 */

/** Host plugin body — no host-side behavior for the input trigger engine. */
export function apply(): void {}
