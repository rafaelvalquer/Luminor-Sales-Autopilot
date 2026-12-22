export type Clock = () => number;

export const systemClock: Clock = () => Date.now();

export function fixedClock(value: number): Clock {
  return () => value;
}
