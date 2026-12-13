import { describe, expect, it } from 'vitest';
import { COFFEE_BELT_COORDINATES, getCoffeeBeltCoordinate } from './coffeeBelt';
import worldTopology from './worldAtlas110m.json';

// П.1 копилки «живой прогон» (feat/cupping-journey-fixes): лот «Лаос Болавен»
// открыл силуэт Лаоса на карте пояса, но булавки не было — словарь координат
// знал только три страны, а компонент молча пропускал маркер. Два контракта
// закрывают класс ошибки: Laos обязан иметь булавку (явный пункт владельца),
// и любая страна из топологии атласа обязана резолвиться (фолбэк-центроид),
// чтобы ни одна будущая страна из Lot.country снова не потеряла булавку молча.

describe('coffeeBelt — getCoffeeBeltCoordinate', () => {
  it('resolves Laos to its hand-picked pin (Вьентьян), not to the centroid fallback', () => {
    expect(getCoffeeBeltCoordinate('Laos')).toEqual([102.63, 17.97]);
  });

  it('prefers dictionary capitals over the centroid fallback', () => {
    expect(getCoffeeBeltCoordinate('Colombia')).toEqual(COFFEE_BELT_COORDINATES.Colombia);
    expect(getCoffeeBeltCoordinate('Ethiopia')).toEqual(COFFEE_BELT_COORDINATES.Ethiopia);
    expect(getCoffeeBeltCoordinate('Kenya')).toEqual(COFFEE_BELT_COORDINATES.Kenya);
  });

  it('falls back to the atlas centroid for countries missing from the dictionary', () => {
    // Brazil, Vietnam, Guatemala — real coffee origins a roaster can type
    // into Lot.country without anyone updating the dictionary first.
    for (const country of ['Brazil', 'Vietnam', 'Guatemala', 'Peru', 'Indonesia']) {
      const coordinate = getCoffeeBeltCoordinate(country);
      expect(coordinate, country).toBeDefined();
      expect(coordinate![0], `${country} longitude`).toBeGreaterThanOrEqual(-180);
      expect(coordinate![0], `${country} longitude`).toBeLessThanOrEqual(180);
      expect(coordinate![1], `${country} latitude`).toBeGreaterThanOrEqual(-90);
      expect(coordinate![1], `${country} latitude`).toBeLessThanOrEqual(90);
    }
    // The fallback must actually sit inside the country's own rough box —
    // a wrong-side-of-the-world centroid would be worse than no pin.
    const brazil = getCoffeeBeltCoordinate('Brazil')!;
    expect(brazil[0]).toBeGreaterThan(-75); // east of the Andes
    expect(brazil[1]).toBeLessThan(5); // south of the equator
    const vietnam = getCoffeeBeltCoordinate('Vietnam')!;
    expect(vietnam[0]).toBeGreaterThan(100);
    expect(vietnam[1]).toBeGreaterThan(5);
  });

  it('guard: every country in worldAtlas110m.json resolves to a coordinate', () => {
    const names = (worldTopology as { objects: { countries: { geometries: { properties: { name: string } }[] } } })
      .objects.countries.geometries.map((geometry) => geometry.properties.name);
    expect(names.length).toBeGreaterThan(150);
    const unresolved = names.filter((name) => getCoffeeBeltCoordinate(name) === undefined);
    expect(unresolved).toEqual([]);
  });

  it('returns undefined only for names the atlas itself does not contain', () => {
    expect(getCoffeeBeltCoordinate('Atlantis')).toBeUndefined();
  });
});
