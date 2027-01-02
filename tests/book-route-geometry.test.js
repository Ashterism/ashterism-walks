import test from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { parseBritishGrid, britishGridToLonLat, gridArea } from '../src/british-grid.js'
import { validateRouteParts, geojsonRouteParts, gpxRouteParts, routeDistanceKm, routeDocument, routeSha256 } from '../src/book-route-geometry.js'

test('printed National Grid references are squares with their stated precision',()=>{
  assert.deepEqual([parseBritishGrid('SX 12 45').easting, parseBritishGrid('SX 12 45').northing, parseBritishGrid('SX 12 45').size],[212000,45000,1000])
  assert.deepEqual([parseBritishGrid('SX 123 456').easting,parseBritishGrid('SX 123 456').northing,parseBritishGrid('SX 123 456').size],[212300,45600,100])
  assert.deepEqual([parseBritishGrid('SX 1234 5678').easting,parseBritishGrid('SX 1234 5678').northing,parseBritishGrid('SX 1234 5678').size],[212340,56780,10])
  assert.equal(parseBritishGrid('SX 12345'),null)
  assert.equal(parseBritishGrid('invalid'),null)
  const area=gridArea('SX 12 45')
  assert.equal(area.polygon.geometry.type,'Polygon')
  assert.equal(area.polygon.geometry.coordinates[0].length,5)
  assert.notDeepEqual(area.polygon.geometry.coordinates[0][0],area.polygon.geometry.coordinates[0][1])
})

test('OSGB36 grid transformation lands near the WGS84 reference location',()=>{
  const [lon,lat]=britishGridToLonLat(530000,180000)
  assert.ok(Math.abs(lon-(-0.12835394))<0.002, 'London easting longitude')
  assert.ok(Math.abs(lat-51.50399083)<0.002, 'London northing latitude')
})

test('GPX segments and GeoJSON multipart geometry remain separate',()=>{
  const points=[[-4,50.5],[-4.01,50.51]]
  const other=[[-4.02,50.52],[-4.03,50.53]]
  assert.deepEqual(geojsonRouteParts({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'MultiLineString',coordinates:[points,other]}}]}),[points,other])
  const fixtures = {
    documentElement:{localName:'gpx'},
    getElementsByTagName:name=>name==='parsererror'?[]:[],
    getElementsByTagNameNS:(_ns,name)=>name==='trkseg'
      ? [points,other].map(part=>({children:part.map(([lon,lat])=>({localName:'trkpt',getAttribute:key=>String(key==='lon'?lon:lat)}))}))
      :[]
  }
  class Parser { parseFromString(){return fixtures} }
  assert.deepEqual(gpxRouteParts('<gpx/>',Parser),[points,other])
})

test('distance, validation and route document agree with the shared Media format',async()=>{
  const parts=[[[-4,50],[-4,50.01]],[[-4.1,50.1],[-4.1,50.11]]]
  const km=routeDistanceKm(parts)
  assert.ok(km>2.1&&km<2.4)
  const key='a'.repeat(64)
  const doc=routeDocument(key,parts)
  assert.deepEqual(doc,{schemaVersion:1,walkKey:key,parts})
  assert.match(await routeSha256(doc,webcrypto.subtle),/^[a-f0-9]{64}$/)
  assert.throws(()=>validateRouteParts([[[-4,50],[-4,50]]]),/different/)
  assert.throws(()=>validateRouteParts([[[10,50],[10.1,50.1]]]),/Great Britain/)
})
