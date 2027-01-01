// OS National Grid (EPSG:27700) area and approximate WGS84 conversion.
// Printed references identify a square, never an exact starting point.
const letters = 'ABCDEFGHJKLMNOPQRSTUVWXYZ';
const rad = Math.PI / 180;

export function parseBritishGrid(ref) {
  if (typeof ref !== 'string') return null;
  const value = ref.toUpperCase().replace(/\s+/g, '');
  const match = /^([A-HJ-Z]{2})(\d{0,10})$/.exec(value);
  if (!match || match[2].length % 2) return null;
  const a = letters.indexOf(match[1][0]);
  const b = letters.indexOf(match[1][1]);
  if (a < 0 || b < 0) return null;
  const e100 = ((a - 2 + 25) % 5) * 5 + b % 5;
  const n100 = 19 - Math.floor(a / 5) * 5 - Math.floor(b / 5);
  const digits = match[2].length / 2;
  const size = 10 ** (5 - digits);
  const easting = e100 * 100000 + Number((match[2].slice(0, digits) || '0').padEnd(5, '0'));
  const northing = n100 * 100000 + Number((match[2].slice(digits) || '0').padEnd(5, '0'));
  if (easting < 0 || northing < 0 || n100 < 0 || n100 > 12) return null;
  return { reference: ref.trim(), easting, northing, size, precision: size === 1 ? '1 m' : size >= 1000 ? `${size / 1000} km` : `${size} m` };
}

// Reverse British National Grid transverse Mercator, then Airy 1830 -> WGS84
// via the published OSGB36 seven-parameter Helmert transformation.
// Approximately metre-scale conversion; printed grid precision dominates.
export function britishGridToLonLat(E, N) {
  const a = 6377563.396, b = 6356256.909, F0 = 0.9996012717;
  const lat0 = 49 * rad, lon0 = -2 * rad, N0 = -100000, E0 = 400000;
  const e2 = 1 - (b * b) / (a * a), n = (a - b) / (a + b);
  let phi = lat0, M = 0;
  do {
    phi = (N - N0 - M) / (a * F0) + phi;
    const d = phi - lat0, s = phi + lat0;
    M = b * F0 * (
      (1 + n + 5*n*n/4 + 5*n*n*n/4) * d
      - (3*n + 3*n*n + 21*n*n*n/8) * Math.sin(d) * Math.cos(s)
      + (15*n*n/8 + 15*n*n*n/8) * Math.sin(2*d) * Math.cos(2*s)
      - 35*n*n*n/24 * Math.sin(3*d) * Math.cos(3*s)
    );
  } while (Math.abs(N - N0 - M) > 0.00001);
  const sin = Math.sin(phi), cos = Math.cos(phi), tan = Math.tan(phi);
  const nu = a*F0/Math.sqrt(1-e2*sin*sin);
  const rho = a*F0*(1-e2)/Math.pow(1-e2*sin*sin, 1.5);
  const eta2 = nu/rho - 1, de = E - E0;
  const t2 = tan*tan, t4 = t2*t2;
  const VII = tan/(2*rho*nu);
  const VIII = tan/(24*rho*nu**3)*(5+3*t2+eta2-9*t2*eta2);
  const IX = tan/(720*rho*nu**5)*(61+90*t2+45*t4);
  const X = 1/(cos*nu);
  const XI = 1/(cos*6*nu**3)*(nu/rho+2*t2);
  const XII = 1/(cos*120*nu**5)*(5+28*t2+24*t4);
  const XIIA = 1/(cos*5040*nu**7)*(61+662*t2+1320*t4+720*t2*t4);
  const latitude = phi - VII*de**2 + VIII*de**4 - IX*de**6;
  const longitude = lon0 + X*de - XI*de**3 + XII*de**5 - XIIA*de**7;

  const h = 0, v = a/Math.sqrt(1-e2*Math.sin(latitude)**2);
  const x = (v+h)*Math.cos(latitude)*Math.cos(longitude);
  const y = (v+h)*Math.cos(latitude)*Math.sin(longitude);
  const z = ((1-e2)*v+h)*Math.sin(latitude);
  const s = 1 - 20.4894e-6, arcsec = rad/3600;
  const rx = 0.1502*arcsec, ry = 0.2470*arcsec, rz = 0.8421*arcsec;
  const Xw = 446.448 + s*x - rz*y + ry*z;
  const Yw = -125.157 + rz*x + s*y - rx*z;
  const Zw = 542.060 - ry*x + rx*y + s*z;

  const aw = 6378137, bw = 6356752.314245, ew = 1 - bw*bw/(aw*aw);
  const p = Math.hypot(Xw, Yw);
  let wphi = Math.atan2(Zw, p*(1-ew));
  for (let i = 0; i < 8; i++) {
    const nw = aw/Math.sqrt(1-ew*Math.sin(wphi)**2);
    wphi = Math.atan2(Zw + ew*nw*Math.sin(wphi), p);
  }
  return [Math.atan2(Yw, Xw)/rad, wphi/rad];
}

export function gridArea(ref) {
  const r = parseBritishGrid(ref);
  if (!r) return null;
  const { easting: e, northing: n, size: s } = r;
  const ring = [
    britishGridToLonLat(e,n),
    britishGridToLonLat(e+s,n),
    britishGridToLonLat(e+s,n+s),
    britishGridToLonLat(e,n+s)
  ];
  return { ...r, centre: britishGridToLonLat(e+s/2,n+s/2),
    polygon: {type:'Feature',properties:{reference:r.reference,precision:r.precision},geometry:{type:'Polygon',coordinates:[[...ring,ring[0]]]}} };
}
