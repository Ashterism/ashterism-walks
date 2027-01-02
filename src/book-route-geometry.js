// Geometry format shared with Moorbox PR #18: {schemaVersion:1,walkKey,parts}.
// Parts are WGS84 [longitude, latitude] arrays; disconnected GPX segments stay separate.
export const MAX_ROUTE_POINTS = 25000;

export function validateRouteParts(parts) {
  if (!Array.isArray(parts) || !parts.length) throw new Error('A route needs at least one line.');
  let count = 0, movement = false;
  const result = parts.map(part => {
    if (!Array.isArray(part) || part.length < 2) throw new Error('Each route line needs at least two points.');
    const line = part.map(p => {
      if (!Array.isArray(p) || p.length !== 2 || !p.every(v => typeof v === 'number' && Number.isFinite(v)) ||
          p[0] < -9 || p[0] > 3 || p[1] < 49 || p[1] > 61) throw new Error('Route points must be in Great Britain.');
      if (++count > MAX_ROUTE_POINTS) throw new Error('Route exceeds 25,000 points.');
      return [p[0], p[1]];
    });
    if (line.some((p,i)=>i>0 && (p[0]!==line[i-1][0] || p[1]!==line[i-1][1]))) movement = true;
    return line;
  });
  if (!movement) throw new Error('Add at least two different route points.');
  return result;
}

export function geojsonRouteParts(doc) {
  const parts = [];
  const collect = value => {
    if (!value || typeof value !== 'object') return;
    if (value.type === 'Feature') collect(value.geometry);
    else if (value.type === 'FeatureCollection') (value.features || []).forEach(collect);
    else if (value.type === 'GeometryCollection') (value.geometries || []).forEach(collect);
    else if (value.type === 'LineString') parts.push(value.coordinates?.map(p => Array.isArray(p) ? p.slice(0,2) : p));
    else if (value.type === 'MultiLineString') parts.push(...(value.coordinates||[]).map(line => line.map(p => Array.isArray(p) ? p.slice(0,2) : p)));
  };
  collect(doc);
  return validateRouteParts(parts);
}

export function gpxRouteParts(xmlText, Parser = globalThis.DOMParser) {
  if (!Parser) throw new Error('GPX parsing requires a browser.');
  const xml = new Parser().parseFromString(xmlText, 'application/xml');
  if (xml.getElementsByTagName('parsererror').length || xml.documentElement.localName !== 'gpx')
    throw new Error('Not a valid GPX file.');
  const read = (parent, name) => Array.from(parent.children).filter(n => n.localName === name).map(node => {
    const lat = node.getAttribute('lat'), lon = node.getAttribute('lon');
    if (!lat?.trim() || !lon?.trim()) throw new Error('A GPX point is missing coordinates.');
    return [Number(lon), Number(lat)];
  });
  const tracks = Array.from(xml.getElementsByTagNameNS('*', 'trkseg'))
    .map(segment => read(segment, 'trkpt')).filter(part => part.length >= 2);
  const routes = tracks.length ? tracks : Array.from(xml.getElementsByTagNameNS('*','rte'))
    .map(route => read(route, 'rtept')).filter(part => part.length >= 2);
  return validateRouteParts(routes);
}

const haversineKm = (a,b) => {
  const rad = Math.PI/180, lat1 = a[1]*rad, lat2 = b[1]*rad;
  const dy=(b[1]-a[1])*rad/2, dx=(b[0]-a[0])*rad/2;
  const q=Math.sin(dy)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dx)**2;
  return 12742*Math.asin(Math.min(1,Math.sqrt(q)));
};

export function routeDistanceKm(parts) {
  return parts.reduce((sum,part)=>sum+part.reduce((d,p,i)=>i ? d+haversineKm(part[i-1],p):d,0),0);
}

export function routeFeature(parts) {
  return { type:'Feature', properties:{}, geometry:{type:'MultiLineString',coordinates:parts} };
}

export function routeDocument(key,parts) {
  return { schemaVersion:1, walkKey:key, parts:validateRouteParts(parts) };
}

export async function routeSha256(document, subtle = globalThis.crypto?.subtle) {
  if (!subtle) throw new Error('Secure browser context is required to save routes.');
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(document)));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
