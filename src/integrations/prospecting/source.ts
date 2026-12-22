/** Porta de fonte de prospecção. Cada fonte autorizada implementa este contrato. */

export interface ProspectQuery {
  city: string;
  state?: string;
  segment: string;
  limit: number;
}

export interface ProspectCompany {
  source: string;
  sourceId: string;
  companyName: string;
  phone?: string;
  email?: string;
  websiteUrl?: string;
  instagramUrl?: string;
  address?: string;
  city?: string;
  state?: string;
  segment?: string;
  lat?: number;
  lon?: number;
  sourceUrl?: string;
  evidence: Record<string, unknown>;
}

export interface ProspectingSource {
  readonly id: string;
  readonly label: string;
  readonly requiresNetwork: boolean;
  search(query: ProspectQuery): Promise<ProspectCompany[]>;
}
