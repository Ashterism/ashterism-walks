import test from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { BOOK_CATALOGUE_ASSET_ID, bookWalkKey } from '../src/book-routes.js'
import { saveBookRoute, readSavedBookRoute, readBookRouteContext } from '../src/book-route-storage.js'

test('private route saves, reopens and records edited immutable versions in the shared catalogue',async()=>{
  const key=await bookWalkKey({id:'dartmoor-book'}, {number:7},webcrypto.subtle)
  const collectionId='11111111-1111-4111-8111-111111111111'
  const policy={id:BOOK_CATALOGUE_ASSET_ID, collectionId, visibility:'authenticated',
    requiredRoles:['walks.private_photos']}
  const items=[]
  const source={schemaVersion:1,walkKey:key,parts:[[[-4.1,50.5],[-4.12,50.51]]]}
  const reply=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body})
  const fetcher=async(url,options={})=>{
    assert.equal(options.headers.Authorization,'Bearer test-editor')
    if(url.endsWith('/v1/assets/'+BOOK_CATALOGUE_ASSET_ID))return reply(policy)
    if(url.includes('/v1/assets?'))return reply({assets:items.map(i=>i.asset)})
    if(options.method==='POST'){
      const metadata=JSON.parse(options.body.get('metadata'))
      const storedDoc=JSON.parse(await options.body.get('file').text())
      assert.equal(storedDoc.schemaVersion,1)
      assert.equal(storedDoc.walkKey,key)
      assert.equal(metadata.visibility,'authenticated')
      assert.deepEqual(metadata.requiredRoles,policy.requiredRoles)
      assert.deepEqual(metadata.links,[{siteId:'ashterism-walks',objectType:'book-walk-route',objectId:BOOK_CATALOGUE_ASSET_ID}])
      const i=items.length+1
      const id='22222222-2222-4222-8222-'+String(i).padStart(12,'0')
      const asset={id,collectionId,createdAt:'2027-01-01T00:00:0'+i+'Z',...metadata}
      items.push({asset,doc:storedDoc})
      return reply(asset,201)
    }
    const id=/\/v1\/assets\/([a-f0-9-]+)\/content$/.exec(url)?.[1]
    if(id)return reply(items.find(item=>item.asset.id===id)?.doc)
    throw Error('Unexpected test URL '+url)
  }
  const opts={book:{id:'dartmoor-book'},walk:{number:7},key,policy,token:'test-editor',
    source:'drawn',fetcher,subtle:webcrypto.subtle}
  const saved=await saveBookRoute({...opts,parts:source.parts})
  assert.equal(items.length,1)
  assert.deepEqual(await readSavedBookRoute(saved,key,'test-editor',fetcher),source.parts)
  const unchanged=await saveBookRoute({...opts,parts:source.parts,existing:saved})
  assert.equal(unchanged.id,saved.id)
  assert.equal(items.length,1,'unchanged route creates no duplicate')
  const edited=[[[-4.1,50.5],[-4.13,50.52]]]
  const newer=await saveBookRoute({...opts,parts:edited,existing:saved})
  assert.notEqual(newer.id,saved.id)
  assert.deepEqual(await readSavedBookRoute(newer,key,'test-editor',fetcher),edited)
  const listing=await readBookRouteContext('test-editor',fetcher)
  assert.equal(listing.latest.get(key).id,newer.id)
  assert.equal(items.length,2,'revisions are versioned without mutating previous route')
})

test('private route upload rejects missing sign-in and invalid geometry',async()=>{
  const policy={id:BOOK_CATALOGUE_ASSET_ID,collectionId:'11111111-1111-4111-8111-111111111111',requiredRoles:['role']}
  const args={book:{id:'x'},walk:{number:1},key:'a'.repeat(64),policy,source:'drawn',
    parts:[[[-4,50],[-4,50.1]]],subtle:webcrypto.subtle}
  await assert.rejects(saveBookRoute({...args,token:null}),/Sign in/)
  await assert.rejects(saveBookRoute({...args,token:'token',parts:[[[-4,50]]]}),/two points/)
})


test('development Walk Books requests use the existing same-origin Media proxy', async t => {
  const previous = globalThis.window
  globalThis.window = { location: { hostname: 'dev.walks.ashterism.com' } }
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous })
  const urls = []
  const policy = {
    id: BOOK_CATALOGUE_ASSET_ID,
    collectionId: '11111111-1111-4111-8111-111111111111',
    visibility: 'authenticated', requiredRoles: ['walks.private_photos']
  }
  const fetcher = async (url, options) => {
    urls.push(url)
    assert.equal(options.headers.Authorization, 'Bearer dev-token')
    if (url.endsWith('/v1/assets/' + BOOK_CATALOGUE_ASSET_ID)) return { ok:true, json:async()=>policy }
    return { ok:true, json:async()=>({assets:[]}) }
  }
  const result = await readBookRouteContext('dev-token', fetcher)
  assert.equal(result.latest.size, 0)
  assert.deepEqual(urls, [
    '/media-proxy/v1/assets/' + BOOK_CATALOGUE_ASSET_ID,
    '/media-proxy/v1/assets?siteId=ashterism-walks&objectType=book-walk-route&objectId=' + BOOK_CATALOGUE_ASSET_ID
  ])
})
