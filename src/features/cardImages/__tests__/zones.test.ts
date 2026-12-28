import { MIN_SIDE, moved, newZone, placeOf, resized } from '../zones';

const zone = { x: 0.1, y: 0.2, width: 0.3, height: 0.1, text: 'Núcleo' };

it('a zone never leaves the image nor becomes too small to touch', () => {
  expect(moved(zone, 0.05, -0.1)).toEqual({ ...zone, x: 0.15, y: 0.1 });
  expect(moved(zone, 5, 5)).toEqual({ ...zone, x: 0.7, y: 0.9 });
  expect(moved(zone, -5, -5)).toEqual({ ...zone, x: 0, y: 0 });
  expect(resized(zone, 5, 5)).toEqual({ ...zone, width: 0.9, height: 0.8 });
  expect(resized(zone, -5, -5)).toEqual({ ...zone, width: MIN_SIDE, height: MIN_SIDE });
  // A smaller one, made elsewhere, does not grow by itself.
  expect(resized({ ...zone, width: 0.02 }, -1, 0).width).toBe(0.02);
});

it('the twenty zones a card can have start inside the image', () => {
  for (let i = 0; i < 20; i++) {
    const { x, y, width, height } = newZone(i);
    expect(x + width).toBeLessThanOrEqual(1);
    expect(y + height).toBeLessThanOrEqual(1);
  }
});

it('tells its place in words', () => {
  expect(placeOf(zone).replaceAll('\u00a0', ' ')).toBe('A 10 % del borde izquierdo y a 20 % del borde de arriba. Mide 30 % de ancho y 10 % de alto.');
});
