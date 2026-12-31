import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, webcrypto } from 'node:crypto'
import { BOOK_CATALOGUE_ASSET_ID, BOOK_ROUTE_LINK, bookWalkKey, privatePolicy, latestBookRoutes, bookGeoJson } from '../src/book-routes.js'

const policy = {id: BOOK_CATALOGUE_ASSET_ID, collectionId: '11111111-1111-4111-8111-111111111111', visibility: 'authenticated', requiredRoles: ['member', 'reader']}
const key = 'a'.repeat(64)
const asset = (sequence, overrides = {}) => ({
  id: '22222222-2222-4222-8222-' + String(sequence).padStart(12, '0'),
  collectionId: policy.collectionId,
  visibility: 'authenticated',
  requiredRoles: ['reader', 'member'],
  links: [BOOK_ROUTE_LINK],
  createdAt: '2026-12-31T12:00:00Z',
  custom: {schemaVersion: 1, bookWalkKey: key},
  ...overrides
})

test('walk key is stable across the two apps and number representation', async () => {
  const expected = createHash('sha256').update(JSON.stringify(['book-1', '3'])).digest('hex')
  assert.equal(await bookWalkKey({id:'book-1'}, {number:3}, webcrypto.subtle), expected)
  assert.equal(await bookWalkKey({id:'book-1',title:'changed'}, {number:'3'}, webcrypto.subtle), expected)
  await assert.rejects(bookWalkKey({}, {number:3}, webcrypto.subtle))
})

test('only authenticated catalogue policy is accepted', () => {
  assert.equal(privatePolicy(policy), policy)
  assert.throws(() => privatePolicy({...policy, visibility:'public'}))
  assert.throws(() => privatePolicy({...policy, requiredRoles:null}))
})

test('selects newest correctly linked matching private version; ignores invalid/public assets', () => {
  const old = asset(1), latest = asset(2)
  const listing = {assets: [
    latest, old,
    asset(3, {visibility:'public'}),
    asset(4, {requiredRoles:[]}),
    asset(5, {links:[]}),
    asset(6, {links:{}}),
    asset(7, {createdAt:'2026-12-30T12:00:00Z'}),
    asset(8, {collectionId:'33333333-3333-4333-8333-333333333333'})
  ]}
  assert.equal(latestBookRoutes(listing, policy).get(key), latest)
  assert.throws(() => latestBookRoutes({}, policy))
})

test('exports independent multipart lines and rejects invalid coordinates or mismatched routes', () => {
  const parts = [[[-4,50.5],[-4.01,50.51]],[[-4.1,50.6],[-4.11,50.61]]]
  assert.deepEqual(bookGeoJson({schemaVersion:1,walkKey:key,parts},key).geometry, {type:'MultiLineString', coordinates:parts})
  assert.throws(() => bookGeoJson({schemaVersion:1,walkKey:'different',parts},key))
  assert.throws(() => bookGeoJson({schemaVersion:1,walkKey:key,parts:[[[99,99],[0,50]]]},key))
})
