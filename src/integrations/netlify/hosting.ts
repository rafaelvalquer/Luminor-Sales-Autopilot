/** Porta de hospedagem. O adaptador real é o Netlify; testes usam fakes. */

export interface HostedSite {
  siteId: string;
  name: string;
  url: string;
  adminUrl?: string;
  sslUrl?: string;
  customDomain?: string | null;
}

export interface DeployResult {
  siteId: string;
  deployId: string;
  deployUrl: string;
  state: string;
}

export interface DeployStatus {
  deployId: string;
  state: string;
  deployUrl: string;
  errorMessage?: string | null;
  createdAt?: string;
}

export interface SslStatus {
  state: string;
  url?: string;
  valid: boolean;
}

export interface DeployDirectoryInput {
  siteId: string;
  directory: string;
  title?: string;
  draft: boolean;
}

export interface HostingProvider {
  readonly id: string;
  createSite(input: { name: string }): Promise<HostedSite>;
  getSite(siteId: string): Promise<HostedSite>;
  listSites(): Promise<HostedSite[]>;
  deployDirectory(input: DeployDirectoryInput): Promise<DeployResult>;
  getDeploy(deployId: string): Promise<DeployStatus>;
  rollback(siteId: string, deployId: string): Promise<DeployResult>;
  setCustomDomain(siteId: string, domain: string): Promise<HostedSite>;
  getSsl(siteId: string): Promise<SslStatus>;
}
