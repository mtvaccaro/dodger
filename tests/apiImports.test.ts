import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Every Vercel function must load with the real dependencies, unmocked. A bad import
// (web-push 4 has no default export) crashes the function before it can answer.
const dir = new URL('../api/', import.meta.url)
const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => !f.startsWith('_lib'))

describe('api functions load', () => {
  for (const f of files.filter((f) => f.endsWith('.js')))
    it(f, async () => {
      const m = await import(new URL(f, dir).href)
      expect(Object.keys(m).length).toBeGreaterThan(0)
    })
})
