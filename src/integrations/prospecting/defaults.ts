import { createGooglePlacesProspectingSource } from "./google-places-source.js";
import { createOverpassProspectingSource } from "./overpass-source.js";
import type { ProspectingSource } from "./source.js";

/** Fontes autorizadas padrão: OSM/Overpass sempre; Google Places se houver chave. */
export function createDefaultProspectingSources(
  options: { googlePlacesApiKey?: string; userAgent?: string } = {},
): ProspectingSource[] {
  const sources: ProspectingSource[] = [
    createOverpassProspectingSource(options.userAgent ? { userAgent: options.userAgent } : {}),
  ];
  if (options.googlePlacesApiKey) {
    sources.push(createGooglePlacesProspectingSource({ apiKey: options.googlePlacesApiKey }));
  }
  return sources;
}
