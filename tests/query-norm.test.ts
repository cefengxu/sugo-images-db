import { describe, it, expect } from 'vitest';
import { normalizeAttractionQuery } from '../src/normalize/queryNorm.js';

describe('normalizeAttractionQuery', () => {
  it.each([
    ['The Eiffel Tower', 'eiffel tower'],
    ['Eiffel Tower, Paris', 'eiffel tower'],
    ['Eiffel Tower in Paris', 'eiffel tower'],
    ['Great Wall of China', 'great wall'],
    ['The Louvre', 'louvre'],
    ['Roman Colosseum', 'roman colosseum'],
    ['The Colosseum', 'colosseum'],
    ['Elizabeth Tower', 'elizabeth tower'],
    ['The Sydney Opera House', 'sydney opera house'],
    ["Qal'at Jarmo", 'qalat jarmo'],
    ['National Aquarium (Baltimore)', 'national aquarium'],
    ['National Aquarium in Baltimore', 'national aquarium'],
    ['The Causses and the Cévennes, Mediterranean agro-pastoral Cultural Landscape', 'causses and the cevennes'],
    ['Palace of Versailles', 'palace of versailles'],
    ['Dōtonbori', 'dotonbori'],
    ['  Eiffel   Tower  ', 'eiffel tower'],
    ['埃菲尔铁塔', '埃菲尔铁塔'],
  ])('normalizes %s to %s', (input, expected) => {
    expect(normalizeAttractionQuery(input)).toBe(expected);
  });

  it('returns empty when nothing usable remains', () => {
    expect(normalizeAttractionQuery('(Paris)')).toBe('');
    expect(normalizeAttractionQuery('')).toBe('');
    expect(normalizeAttractionQuery('   ')).toBe('');
  });
});
