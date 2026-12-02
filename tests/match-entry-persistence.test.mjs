import test from 'node:test'
import assert from 'node:assert/strict'
import { syncOfficialBonus, syncMatchEvents } from '../lib/match-entry-persistence.ts'
import { getMatchEventNarrative, MATCH_EVENT_OPTIONS } from '../lib/match-events.ts'
import { isOfficialBonusType } from '../lib/official-bonuses.ts'
import { selectEditorialHighlights } from '../lib/editorial-highlights.ts'

const officialTypes = ['suarez', 'miroir', 'capitaine']

class Query {
  constructor(db, table) {
    this.db = db
    this.table = table
    this.predicates = []
    this.operation = 'select'
  }
  select() { return this }
  eq(column, value) { this.predicates.push((row) => row[column] === value); return this }
  neq(column, value) { this.predicates.push((row) => row[column] !== value); return this }
  in(column, values) { this.predicates.push((row) => values.includes(row[column])); return this }
  update(value) { this.operation = 'update'; this.value = value; return this }
  insert(value) { this.operation = 'insert'; this.value = value; return this }
  delete() { this.operation = 'delete'; return this }
  single() { return Promise.resolve(this.execute()).then(({ data, error }) => ({ data: data?.[0] ?? null, error })) }
  execute() {
    const rows = this.db[this.table]
    const matches = (row) => this.predicates.every((predicate) => predicate(row))
    if (this.operation === 'select') return { data: rows.filter(matches).map((row) => ({ ...row })), error: null }
    if (this.operation === 'insert') {
      const row = { ...this.value, id: `row-${++this.db.sequence}`, is_active: this.value.is_active ?? true }
      rows.push(row)
      return { data: [row], error: null }
    }
    if (this.operation === 'update') {
      const selected = rows.filter(matches)
      selected.forEach((row) => Object.assign(row, this.value))
      return { data: selected, error: null }
    }
    this.db[this.table] = rows.filter((row) => !matches(row))
    return { data: [], error: null }
  }
  then(resolve, reject) { Promise.resolve(this.execute()).then(resolve, reject) }
}

function makeDb() {
  return {
    sequence: 0,
    match_bonuses: [{ id: 'legacy', match_id: 'm', manager_id: 'coach', bonus_type: 'coaching', bonus_outcome: 'coaching_winning', highlight: true }],
    match_events: [{ id: 'event-1', match_id: 'm', team_id: 'team', manager_id: 'coach', event_type: 'coaching_goal', highlight: true, is_active: true }],
    from(table) { return new Query(this, table) },
  }
}

for (const bonusHighlight of [false, true]) {
  for (const eventHighlight of [false, true]) {
    test(`independent highlights: bonus=${bonusHighlight}, event=${eventHighlight}`, async () => {
      const db = makeDb()
      assert.deepEqual(await syncOfficialBonus(db, 'm', 'coach', { type: 'suarez', outcome: 'win', highlight: bonusHighlight }, officialTypes), { ok: true })
      assert.deepEqual(await syncMatchEvents(db, 'm', 'team', 'coach', [{ id: 'event-1', type: 'coaching_goal', highlight: eventHighlight }]), { ok: true })
      const official = db.match_bonuses.filter((row) => officialTypes.includes(row.bonus_type))
      assert.equal(official.length, 1)
      assert.equal(official[0].highlight, bonusHighlight)
      assert.equal(db.match_events.find((row) => row.id === 'event-1').highlight, eventHighlight)
      assert.equal(db.match_bonuses.find((row) => row.id === 'legacy').highlight, true)
      const selected = selectEditorialHighlights(db.match_bonuses, db.match_events.filter((row) => row.is_active))
      assert.equal(selected.bonuses.length, Number(bonusHighlight))
      assert.equal(selected.events.length, Number(eventHighlight))
    })
  }
}

test('editing keeps the official bonus and event ids without duplicates', async () => {
  const db = makeDb()
  await syncOfficialBonus(db, 'm', 'coach', { type: 'suarez', outcome: 'win', highlight: false }, officialTypes)
  const bonusId = db.match_bonuses.find((row) => row.bonus_type === 'suarez').id
  await syncOfficialBonus(db, 'm', 'coach', { type: 'miroir', outcome: 'mirror_genius', highlight: true }, officialTypes)
  await syncMatchEvents(db, 'm', 'team', 'coach', [{ id: 'event-1', type: 'coaching_assist', highlight: false }])
  assert.equal(db.match_bonuses.find((row) => row.id === bonusId).bonus_type, 'miroir')
  assert.equal(db.match_bonuses.filter((row) => officialTypes.includes(row.bonus_type)).length, 1)
  assert.equal(db.match_events.filter((row) => row.is_active).length, 1)
  assert.equal(db.match_events.find((row) => row.id === 'event-1').event_type, 'coaching_assist')
})

test('removing an event preserves its history and does not erase the bonus', async () => {
  const db = makeDb()
  await syncOfficialBonus(db, 'm', 'coach', { type: 'capitaine', outcome: 'win', highlight: false }, officialTypes)
  await syncMatchEvents(db, 'm', 'team', 'coach', [{ id: 'event-1', type: 'captain_mpg_goal', highlight: true }])
  assert.equal(db.match_bonuses.filter((row) => officialTypes.includes(row.bonus_type)).length, 1)
  await syncMatchEvents(db, 'm', 'team', 'coach', [])
  assert.equal(db.match_events.find((row) => row.id === 'event-1').is_active, false)
  assert.equal(db.match_bonuses.filter((row) => officialTypes.includes(row.bonus_type)).length, 1)
})

test('all five complementary events have a narrative and consume no official bonus', () => {
  assert.equal(MATCH_EVENT_OPTIONS.length, 5)
  for (const event of MATCH_EVENT_OPTIONS) {
    assert.ok(getMatchEventNarrative(event.value, 'Thomas').includes('Thomas'))
    assert.equal(isOfficialBonusType(event.value), false)
  }
  assert.equal(isOfficialBonusType('capitaine'), true)
  assert.equal(isOfficialBonusType('coaching'), false)
})
