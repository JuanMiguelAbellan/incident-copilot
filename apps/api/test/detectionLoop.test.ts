import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DetectionLoop } from '../src/detectionLoop.js'
import { IncidentStore } from '../src/store.js'

test('a scripted scenario opens an incident on the right service and resolves once it ends and stays quiet', async () => {
  const store = await IncidentStore.load()
  const loop = new DetectionLoop(store, { seed: 5, injectionChance: 0, quietTicksToResolve: 5 })
  loop.feed.addScenario({ kind: 'cpu_runaway', service: 'payment-api', startTick: 35, durationTicks: 40 })

  for (let i = 0; i < 120; i++) await loop.tick()

  const incidents = store.listIncidents()
  assert.equal(incidents.length, 1)
  assert.equal(incidents[0]!.service, 'payment-api')
  assert.equal(incidents[0]!.status, 'resolved')
  assert.ok(incidents[0]!.resolvedAtTick! > 75) // scenario ends at tick 75; resolution only follows after that
})

test('never opens an incident on a service with no scenario', async () => {
  const store = await IncidentStore.load()
  const loop = new DetectionLoop(store, { seed: 5, injectionChance: 0 })
  loop.feed.addScenario({ kind: 'error_spike', service: 'payment-api', startTick: 35, durationTicks: 30 })

  for (let i = 0; i < 90; i++) await loop.tick()

  assert.ok(store.listIncidents().every((i) => i.service === 'payment-api'))
})

test('applying the correct remediation resolves the incident well before the scenario would otherwise end', async () => {
  const store = await IncidentStore.load()
  const loop = new DetectionLoop(store, { seed: 5, injectionChance: 0, quietTicksToResolve: 5 })
  loop.feed.addScenario({ kind: 'cpu_runaway', service: 'payment-api', startTick: 35, durationTicks: 80 }) // would otherwise run until tick 115

  for (let i = 0; i < 55; i++) await loop.tick() // well into the incident, nowhere near its scheduled end
  assert.equal(store.listIncidents()[0]!.status, 'open')

  const { matchedScenario } = loop.applyRemediation('payment-api', 'scale')
  assert.equal(matchedScenario, true)

  for (let i = 0; i < 25; i++) await loop.tick()
  assert.equal(store.listIncidents()[0]!.status, 'resolved')
  assert.ok(store.listIncidents()[0]!.resolvedAtTick! < 115)
})

test('getHistory returns a trailing window, oldest first, capped at the requested size', async () => {
  const store = await IncidentStore.load()
  const loop = new DetectionLoop(store, { seed: 1, injectionChance: 0 })
  for (let i = 0; i < 20; i++) await loop.tick()

  const history = loop.getHistory('payment-api', 5)
  assert.equal(history.length, 5)
  assert.ok(history[0]!.tick < history[4]!.tick)
})
