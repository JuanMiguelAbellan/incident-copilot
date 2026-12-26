import assert from 'node:assert/strict'
import { test } from 'node:test'
import { schemaToHint } from '../src/schema.js'

test('renders a simple object schema with required fields', () => {
  const hint = schemaToHint({
    type: 'object',
    properties: { city: { type: 'string' } },
    required: ['city'],
  })
  assert.equal(hint, '{"city": string}')
})

test('marks a field not in "required" as optional with a "?"', () => {
  const hint = schemaToHint({
    type: 'object',
    properties: { city: { type: 'string' }, limit: { type: 'number' } },
    required: ['city'],
  })
  assert.equal(hint, '{"city": string, "limit"?: number}')
})

test('includes a field description in parentheses', () => {
  const hint = schemaToHint({
    type: 'object',
    properties: { id: { type: 'string', description: 'Task id, as returned by list_tasks' } },
    required: ['id'],
  })
  assert.equal(hint, '{"id": string (Task id, as returned by list_tasks)}')
})

test('renders an enum as a union of literals', () => {
  const hint = schemaToHint({
    type: 'object',
    properties: { level: { enum: ['low', 'medium', 'high'] } },
    required: ['level'],
  })
  assert.equal(hint, '{"level": "low" | "medium" | "high"}')
})

test('renders an array field with its item type', () => {
  const hint = schemaToHint({
    type: 'object',
    properties: { tags: { type: 'array', items: { type: 'string' } } },
    required: [],
  })
  assert.equal(hint, '{"tags"?: string[]}')
})

test('falls back to "{}" for a schema with no properties (a no-argument tool)', () => {
  assert.equal(schemaToHint({ type: 'object', properties: {} }), '{}')
  assert.equal(schemaToHint(undefined), '{}')
})

test('integer and boolean map to readable hints, unknown types fall back to "any"', () => {
  const hint = schemaToHint({
    type: 'object',
    properties: { count: { type: 'integer' }, confirm: { type: 'boolean' }, raw: {} },
    required: ['count', 'confirm', 'raw'],
  })
  assert.equal(hint, '{"count": number, "confirm": boolean, "raw": any}')
})
