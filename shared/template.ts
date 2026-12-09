const VAR = /\{\{\s*([\w.-]+)\s*\}\}/g

/** Minimal mustache-like replacement: {{key}} → vars[key], unknown keys become empty. */
export function renderTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(VAR, (_, key: string) => vars[key] ?? '')
}
