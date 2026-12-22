import { systemClock, type Clock } from "../core/clock.js";
import type { Db } from "../db/client.js";

/** Dependências compartilhadas pelos serviços. */
export interface ServiceContext {
  db: Db;
  clock: Clock;
}

export function createContext(db: Db, clock: Clock = systemClock): ServiceContext {
  return { db, clock };
}
