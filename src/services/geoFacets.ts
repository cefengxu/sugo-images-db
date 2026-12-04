import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import {
  CONTINENTS,
  continentOfCountry,
  isKnownContinent,
} from '../geo/regions.js';
import { AppError } from '../errors.js';
import type { CatalogTier } from './attractions.js';

export type ContinentFacet = { id: string; name: string; count: number };
export type CountryFacet = { name: string; continent: string; count: number };

export async function getGeoFacets(continentFilter?: string, tier?: CatalogTier) {
  const filter = (continentFilter || '').trim();
  if (filter && !isKnownContinent(filter)) {
    throw new AppError(400, 'VALIDATION', 'invalid continent');
  }

  const tierClause = tier ? ' AND catalog_tier = :tier' : '';
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT country_primary_zh AS name, COUNT(*) AS count
     FROM attractions
     WHERE country_primary_zh IS NOT NULL AND country_primary_zh <> ''${tierClause}
     GROUP BY country_primary_zh
     ORDER BY count DESC, country_primary_zh ASC`,
    tier ? { tier } : undefined,
  );

  const continentCounts = new Map<string, number>();
  for (const id of CONTINENTS) continentCounts.set(id, 0);

  const countries: CountryFacet[] = [];
  for (const row of rows) {
    const name = String(row.name || '');
    if (!name) continue;
    const count = Number(row.count) || 0;
    const continent = continentOfCountry(name);
    continentCounts.set(continent, (continentCounts.get(continent) || 0) + count);
    countries.push({ name, continent, count });
  }

  const filteredCountries = filter
    ? countries.filter((c) => c.continent === filter)
    : countries;

  filteredCountries.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.name.localeCompare(b.name, 'zh');
  });

  const continents: ContinentFacet[] = CONTINENTS.map((id) => ({
    id,
    name: id,
    count: continentCounts.get(id) || 0,
  }));

  return { continents, countries: filteredCountries };
}
