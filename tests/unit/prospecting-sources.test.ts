import { describe, expect, it } from "vitest";
import {
  buildGooglePlacesRequestBody,
  createGooglePlacesProspectingSource,
  parseGooglePlacesResponse,
} from "../../src/integrations/prospecting/google-places-source.js";
import {
  buildOverpassQuery,
  createOverpassProspectingSource,
  parseOverpassElements,
  resolveSegmentFilter,
} from "../../src/integrations/prospecting/overpass-source.js";

describe("fonte Overpass/OpenStreetMap", () => {
  it("mapeia segmentos comuns para tags OSM", () => {
    expect(resolveSegmentFilter("Restaurante")).toBe('["amenity"="restaurant"]');
    expect(resolveSegmentFilter("padaria")).toBe('["shop"="bakery"]');
    expect(resolveSegmentFilter("amenity=cafe")).toBe('["amenity"="cafe"]');
    expect(resolveSegmentFilter("Estúdio de tatuagem")).toContain('["name"~"Estúdio de tatuagem",i]');
  });

  it("monta consulta com área municipal e limite", () => {
    const query = buildOverpassQuery({ city: "São Paulo", segment: "padaria", limit: 5 });
    expect(query).toContain('area["name"="São Paulo"]');
    expect(query).toContain('["admin_level"="8"]');
    expect(query).toContain('nwr["shop"="bakery"](area.searchArea);');
    expect(query).toContain("out tags 5;");
  });

  it("escapa aspas em nomes de cidade", () => {
    const query = buildOverpassQuery({ city: 'Santa "Bárbara"', segment: "cafe", limit: 1 });
    expect(query).toContain('Santa \\"Bárbara\\"');
  });

  it("interpreta elementos e deduplica por nome + contato", () => {
    const payload = {
      elements: [
        { type: "node", id: 1, tags: { name: "Padaria A", phone: "+55 11 99999-0000", website: "https://a.com", "addr:city": "São Paulo" } },
        { type: "node", id: 2, tags: { name: "Padaria A", phone: "+55 11 99999-0000" } },
        { type: "way", id: 3, tags: { name: "Padaria B" } },
        { type: "node", id: 4, tags: {} },
      ],
    };
    const companies = parseOverpassElements(payload, { city: "São Paulo", segment: "padaria", limit: 10 });
    expect(companies).toHaveLength(2);
    expect(companies[0]?.companyName).toBe("Padaria A");
    expect(companies[0]?.websiteUrl).toBe("https://a.com");
    expect(companies[1]?.sourceId).toBe("way/3");
  });

  it("lança em resposta inesperada", () => {
    expect(() => parseOverpassElements({}, { city: "X", segment: "y", limit: 1 })).toThrow(/inesperada/);
  });

  it("chama a Overpass API com a consulta montada", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ elements: [{ type: "node", id: 10, tags: { name: "Café X" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const source = createOverpassProspectingSource({ fetchImpl, endpoint: "https://overpass.test/interpreter" });
    const companies = await source.search({ city: "Campinas", segment: "cafe", limit: 3 });
    expect(companies[0]?.companyName).toBe("Café X");
    expect(calls[0]?.url).toBe("https://overpass.test/interpreter");
    expect(String(calls[0]?.init?.body)).toContain("data=");
  });

  it("faz fallback entre endpoints Overpass", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      calls.push(String(url));
      if (String(url).includes("primary")) return new Response("sobrecarga", { status: 502 });
      return new Response(JSON.stringify({ elements: [{ type: "node", id: 1, tags: { name: "Empresa X" } }] }), {
        status: 200,
      });
    }) as typeof fetch;

    const source = createOverpassProspectingSource({
      fetchImpl,
      endpoints: ["https://primary.test", "https://fallback.test"],
      maxAttemptsPerEndpoint: 1,
      sleep: async () => {},
    });
    const companies = await source.search({ city: "X", segment: "barbearia", limit: 5 });
    expect(companies[0]?.companyName).toBe("Empresa X");
    expect(calls).toEqual(["https://primary.test", "https://fallback.test"]);
  });

  it("propaga erro HTTP", async () => {
    const fetchImpl = (async () => new Response("erro", { status: 500 })) as typeof fetch;
    const source = createOverpassProspectingSource({ fetchImpl, maxAttemptsPerEndpoint: 1 });
    await expect(source.search({ city: "X", segment: "y", limit: 1 })).rejects.toThrow(/HTTP 500/);
  });
});

describe("fonte Google Places", () => {
  it("monta o corpo da busca", () => {
    const body = buildGooglePlacesRequestBody({ city: "Curitiba", state: "PR", segment: "dentista", limit: 30 });
    expect(body.textQuery).toBe("dentista em Curitiba, PR");
    expect(body.maxResultCount).toBe(20);
    expect(body.regionCode).toBe("BR");
  });

  it("interpreta a resposta", () => {
    const companies = parseGooglePlacesResponse(
      {
        places: [
          {
            id: "p1",
            displayName: { text: "Clínica X" },
            nationalPhoneNumber: "41 99999-0000",
            websiteUri: "https://x.com",
            formattedAddress: "Rua A, 1",
            location: { latitude: -25.4, longitude: -49.2 },
            googleMapsUri: "https://maps.google.com/x",
          },
        ],
      },
      { city: "Curitiba", segment: "dentista", limit: 5 },
    );
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({
      source: "google_places",
      sourceId: "p1",
      companyName: "Clínica X",
      websiteUrl: "https://x.com",
      lat: -25.4,
    });
  });

  it("exige chave configurada", async () => {
    const source = createGooglePlacesProspectingSource();
    await expect(source.search({ city: "X", segment: "y", limit: 1 })).rejects.toThrow(/GOOGLE_PLACES_API_KEY/);
  });

  it("envia headers corretos quando há chave", async () => {
    let captured: RequestInit | undefined;
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      captured = init;
      return new Response(JSON.stringify({ places: [] }), { status: 200 });
    }) as typeof fetch;
    const source = createGooglePlacesProspectingSource({ apiKey: "test-key", fetchImpl });
    await source.search({ city: "X", segment: "y", limit: 2 });
    const headers = captured?.headers as Record<string, string>;
    expect(headers["X-Goog-Api-Key"]).toBe("test-key");
    expect(headers["X-Goog-FieldMask"]).toContain("places.websiteUri");
  });
});
