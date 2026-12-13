// Real [longitude, latitude] coordinates (d3/GeoJSON order) for each
// country's pin — a representative point (its capital), not a country
// centroid, since a capital reads as recognizable on the map. Keyed by the
// exact country name as it appears both in world-atlas's topology
// (lib/data/worldAtlas110m.json, properties.name) and in Lot.country
// (lib/types/coffee.ts) — same English names in both, no translation
// table needed.
export const COFFEE_BELT_COORDINATES: Record<string, [number, number]> = {
  Colombia: [-74.07, 4.71], // Bogotá
  Ethiopia: [38.74, 9.03], // Addis Ababa
  Kenya: [36.82, -1.29], // Nairobi
  Laos: [102.63, 17.97], // Вьентьян
};

// Live-cupping finding (feat/cupping-journey-fixes): a roaster can type any
// country from the atlas into Lot.country (the «Лаос Болавен» lot proved it —
// its silhouette opened on the map while its pin silently never rendered,
// because the dictionary above only knew three countries). A dictionary can
// never enumerate every country a roaster might use, so the class of bug is
// closed here instead: any country present in the same topology the map
// renders falls back to its spherical centroid (d3-geo, computed once from
// worldAtlas110m.json — the exact same features <Geographies> draws, so a
// country with a silhouette always gets a pin). Dictionary entries still win
// over centroids: capitals read better than centroid dots for the countries
// we bothered to list.
import { geoCentroid } from 'd3-geo';
import { feature } from 'topojson-client';
import type { FeatureCollection, Geometry, Polygon, MultiPolygon } from 'geojson';
import type { Topology, GeometryObject } from 'topojson-specification';
import worldTopology from './worldAtlas110m.json';

const topology = worldTopology as unknown as Topology;

const countryCentroids: ReadonlyMap<string, [number, number]> = (() => {
  const countries = feature(
    topology,
    topology.objects.countries as GeometryObject
  ) as FeatureCollection<Polygon | MultiPolygon, { name: string }>;
  const centroids = new Map<string, [number, number]>();
  for (const country of countries.features) {
    const [lon, lat] = geoCentroid(country as unknown as Geometry);
    centroids.set(country.properties.name, [lon, lat]);
  }
  return centroids;
})();

// Where a country's pin anchors: hand-picked capital when listed, atlas
// centroid otherwise. Undefined only for a country name the atlas itself
// doesn't contain (no silhouette either — nothing to anchor to).
export function getCoffeeBeltCoordinate(country: string): [number, number] | undefined {
  return COFFEE_BELT_COORDINATES[country] ?? countryCentroids.get(country);
}
