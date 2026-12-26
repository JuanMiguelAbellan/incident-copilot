/**
 * react-agent-loop's `Tool.parameters` is a human-readable hint shown to the model in the system
 * prompt (e.g. `{"city": string}`), not a JSON Schema the model has to parse. MCP tools advertise a
 * real JSON Schema (`inputSchema`), so this renders a reasonable approximation of one as that hint —
 * it only needs to be clear to the model, not a faithful schema round-trip.
 */

interface JsonSchema {
  type?: string
  properties?: Record<string, JsonSchema>
  required?: string[]
  enum?: unknown[]
  items?: JsonSchema
  description?: string
}

function typeHint(schema: JsonSchema): string {
  if (schema.enum) return schema.enum.map((v) => JSON.stringify(v)).join(' | ')
  switch (schema.type) {
    case 'string':
      return 'string'
    case 'number':
    case 'integer':
      return 'number'
    case 'boolean':
      return 'boolean'
    case 'array':
      return `${schema.items ? typeHint(schema.items) : 'any'}[]`
    case 'object':
      return schema.properties ? schemaToHint(schema) : 'object'
    default:
      return 'any'
  }
}

/** Renders an object JSON Schema as `{"key": type, "key2"?: type}` (optional keys get a `?`). Falls
 * back to `{}` for a schema with no declared properties (a tool that takes no arguments). */
export function schemaToHint(schema: JsonSchema | undefined): string {
  if (!schema?.properties || Object.keys(schema.properties).length === 0) return '{}'
  const required = new Set(schema.required ?? [])
  const fields = Object.entries(schema.properties).map(([key, value]) => {
    const optional = required.has(key) ? '' : '?'
    const suffix = value.description ? ` (${value.description})` : ''
    return `"${key}"${optional}: ${typeHint(value)}${suffix}`
  })
  return `{${fields.join(', ')}}`
}
