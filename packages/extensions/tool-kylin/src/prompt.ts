/** Model guidance for read-only runtime API discovery. */
export const CORDIS_SYSTEM_PROMPT = `# Harness runtime inspection

Use cordis_inspect without query to discover Host and Client providers, then cordis_inspect with a query to read exact Service, Event, Tool, Theme or Slot APIs. This tool is read-only; queries do not invoke business methods.`
