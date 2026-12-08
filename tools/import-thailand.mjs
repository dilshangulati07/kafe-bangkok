// tools/import-thailand.mjs: adds OpenStreetMap cafés from every province
// outside Bangkok to data/osm-cafes.json, keeping the Bangkok cafés there.
//
//   node tools/import-thailand.mjs <(gunzip -c tools/osm-import/rows.json.gz) tools/osm-import/areas.json
//
// rows.json comes from a province-by-province Overpass download made in a
// browser (the same rules as fetch-osm.mjs, checked there): each row is
// [id, provinceCode, lat, lng, shortTags]. areas.json lists the provinces as
// [osmId, "TH-50", "Chiang Mai"]. It also writes meta.areas in cafes.json:
// how many OpenStreetMap cafés each zone has, and whether it's in Bangkok.
import { readFileSync, writeFileSync } from 'node:fs';
import { clean } from './fetch-osm.mjs';

const ROOT = new URL('../', import.meta.url);
const [rowsFile, areasFile] = process.argv.slice(2);
const rows = JSON.parse(readFileSync(rowsFile, 'utf8'));
const areas = JSON.parse(readFileSync(areasFile, 'utf8'));
const cafeData = JSON.parse(readFileSync(new URL('data/cafes.json', ROOT), 'utf8'));
const bangkok = JSON.parse(readFileSync(new URL('data/osm-cafes.json', ROOT), 'utf8'));

const TAGS = { n: 'name', e: 'name:en', t: 'name:th', b: 'brand', r: 'branch', o: 'opening_hours', w: 'website', f: 'facebook', p: 'phone', a: 'addr:street', c: 'cuisine', i: 'internet_access', s: 'outdoor_seating' };
const nameOf = Object.fromEntries(areas.map(([, code, name]) => [code.slice(3), name]));

// Group the rows by province, each group after its "area" marker, as fetch-osm's download does
const elements = [];
const byProvince = {};
for (const row of rows) (byProvince[row[1]] ||= []).push(row);
for (const [code, list] of Object.entries(byProvince)) {
  elements.push({ type: 'area', tags: { 'ISO3166-2': `TH-${code}`, 'name:en': nameOf[code] || code } });
  for (const [id, , lat, lng, short] of list) {
    const tags = {};
    for (const [k, v] of Object.entries(short)) tags[TAGS[k]] = v;
    elements.push({ type: id[0] === 'w' ? 'way' : 'node', id: Number(id.slice(1)), lat, lon: lng, tags, prefiltered: true });
  }
}
const { file: thai } = clean({ elements }, cafeData);

// Merge: one list of zones, stations and brands, with every row's numbers pointing into them
const zones = [...new Set([...bangkok.zones, ...thai.zones])];
const outer = zones.indexOf('Outer Bangkok');
if (outer >= 0) zones.push(zones.splice(outer, 1)[0]);
const brands = [...new Set([...bangkok.brands, ...thai.brands])];
const stations = bangkok.stations;
const remap = (file, row) => {
  const out = { ...row, z: zones.indexOf(file.zones[row.z]) };
  if (row.b !== undefined) out.b = brands.indexOf(file.brands[row.b]);
  if (row.s !== undefined) out.s = stations.findIndex(([n]) => n === file.stations[row.s][0]);
  return out;
};
const ids = new Set(bangkok.cafes.map((row) => row.i));
const cafes = [...bangkok.cafes.map((row) => remap(bangkok, row)), ...thai.cafes.filter((row) => !ids.has(row.i)).map((row) => remap(thai, row))];
const merged = {
  ...bangkok,
  about: 'Cafés across Thailand from OpenStreetMap (amenity=cafe), cleaned by tools/fetch-osm.mjs and tools/import-thailand.mjs. © OpenStreetMap contributors, ODbL 1.0: https://www.openstreetmap.org/copyright',
  checked: bangkok.checked + thai.checked,
  zones, stations, brands, cafes,
};
writeFileSync(new URL('data/osm-cafes.json', ROOT), JSON.stringify(merged));

// meta.areas: every zone with its OpenStreetMap count and region
const inBangkok = (lat, lng) => lat > 13.45 && lat < 14.1 && lng > 100.25 && lng < 100.95;
const areasMeta = {};
for (const row of cafes) {
  const zone = zones[row.z];
  areasMeta[zone] ||= { osm: 0, region: inBangkok(row.y, row.x) ? 'bangkok' : 'thailand' };
  areasMeta[zone].osm += 1;
}
for (const cafe of cafeData.cafes) {
  areasMeta[cafe.zone] ||= { osm: 0, region: inBangkok(cafe.lat, cafe.lng) ? 'bangkok' : 'thailand' };
  if (!inBangkok(cafe.lat, cafe.lng)) areasMeta[cafe.zone].region = 'thailand';
}
cafeData.meta.areas = Object.fromEntries(Object.entries(areasMeta).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(new URL('data/cafes.json', ROOT), `${JSON.stringify(cafeData, null, 2)}\n`);
console.log(`osm-cafes.json: ${bangkok.cafes.length} Bangkok + ${cafes.length - bangkok.cafes.length} more = ${cafes.length} cafés in ${zones.length} zones`);
