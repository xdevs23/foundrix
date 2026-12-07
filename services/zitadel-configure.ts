import { isDeepStrictEqual } from "node:util";

interface PasswordComplexityPolicy {
  minLength: number;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
}

interface LabelPolicy {
  primaryColor: string;
  backgroundColor: string;
  warnColor: string;
  fontColor: string;
  primaryColorDark: string;
  backgroundColorDark: string;
  warnColorDark: string;
  fontColorDark: string;
  hideLoginNameSuffix: boolean;
  disableWatermark: boolean;
  themeMode: number;
  logoUrl: string | null;
  logoUrlDark: string | null;
  iconUrl: string | null;
  iconUrlDark: string | null;
  fontUrl: string | null;
}

interface SecretGeneratorConfig {
  length: number;
  expirySeconds: number;
  includeLowerLetters: boolean;
  includeUpperLetters: boolean;
  includeDigits: boolean;
  includeSymbols: boolean;
}

interface InstanceSettings {
  passwordComplexity: PasswordComplexityPolicy | null;
  branding: LabelPolicy | null;
  languages: {
    default: string | null;
    allowed: string[] | null;
  } | null;
  oidcSettings: {
    accessTokenLifetimeSeconds: number;
    idTokenLifetimeSeconds: number;
    refreshTokenExpirationSeconds: number;
    refreshTokenIdleExpirationSeconds: number;
  } | null;
  secretGenerators: Record<string, SecretGeneratorConfig> | null;
}

export enum IdentityProviderKind {
  Oidc = "oidc",
  OAuth = "oauth",
  Google = "google",
  GitLab = "gitlab",
  GitLabSelfHosted = "gitlab-self-hosted",
  GitHub = "github",
  GitHubEnterprise = "github-enterprise",
  EntraId = "entra-id",
  Apple = "apple",
}

interface ClientSecretPath {
  clientSecretPath: string;
}

interface OAuthEndpoints {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  userEndpoint: string;
}

interface IdentityProviderSettingsByKind {
  [IdentityProviderKind.Oidc]: ClientSecretPath & { issuer: string };
  [IdentityProviderKind.OAuth]: ClientSecretPath & OAuthEndpoints & { idAttribute: string; usePkce: boolean };
  [IdentityProviderKind.Google]: ClientSecretPath;
  [IdentityProviderKind.GitLab]: ClientSecretPath;
  [IdentityProviderKind.GitLabSelfHosted]: ClientSecretPath & { issuer: string };
  [IdentityProviderKind.GitHub]: ClientSecretPath;
  [IdentityProviderKind.GitHubEnterprise]: ClientSecretPath & OAuthEndpoints;
  [IdentityProviderKind.EntraId]: ClientSecretPath & { tenantId: string };
  [IdentityProviderKind.Apple]: { teamId: string; keyId: string; privateKeyPath: string };
}

type IdentityProviderSpecOfKind<K extends IdentityProviderKind> =
  & {
    kind: K;
    name: string;
    clientIdPath: string;
    scopes: string[];
  }
  & IdentityProviderSettingsByKind[K];

export type IdentityProviderSpec = {
  [K in IdentityProviderKind]: IdentityProviderSpecOfKind<K>;
}[IdentityProviderKind];

export interface OrgLoginPolicySpec {
  allowUsernamePassword: boolean;
  allowRegister: boolean;
  allowExternalIdp: boolean;
  forceMfa: boolean;
  forceMfaLocalOnly: boolean;
  allowDomainDiscovery: boolean;
  mfaInitSkipLifetime: ProtoDuration | null;
}

interface OrgSettings {
  passwordComplexity: PasswordComplexityPolicy | null;
  branding: LabelPolicy | null;
  identityProviders: IdentityProviderSpec[];
  loginPolicy: OrgLoginPolicySpec | null;
}

export interface DesiredState {
  apiUrl: string;
  patPath: string;
  adminOrg: string;
  adminUsername: string;
  orgDomains: string[];
  users: { username: string; displayName: string; passwordPath: string }[];
  policies: {
    domainPolicy: {
      userLoginMustBeDomain: boolean;
      validateOrgDomains: boolean;
    };
    loginPolicy: {
      allowRegister: boolean;
      allowExternalIdp: boolean;
      forceMfa: boolean;
      forceMfaLocalOnly: boolean;
      allowDomainDiscovery: boolean;
      mfaInitSkipLifetime: ProtoDuration | null;
    };
    disallowPublicOrgRegistration: boolean;
    enableImpersonation: boolean;
  };
  privacyPolicyLink: string | null;
  instance: InstanceSettings | null;
  orgs: Record<string, OrgSettings> | null;
  projects: Record<string, ProjectSpec>;
  actions: Record<string, ActionSpec>;
  adminIamRoles: string[];
}

export interface ProjectSpec {
  apps: Record<string, AppSpec>;
  samlApps: Record<string, SamlAppSpec>;
  roles: Record<string, { displayName: string }>;
  userGrants: Record<string, string[]>;
}

interface ActionTrigger {
  flowType: string;
  triggerType: string;
}

interface ActionSpec {
  script: string;
  triggers: ActionTrigger[];
  timeout: string;
  allowedToFail: boolean;
}

type AppSpec = ConfidentialAppSpec | PublicAppSpec;

export interface AppConsumerSpec {
  clientIdVar: string;
  user: string;
  clientIdEnvPath: string;
  clientSecretPath: string;
}

interface ConfidentialAppSpec {
  type: "confidential";
  redirectUris: string[];
  outputPath: string;
  accessTokenType: "bearer" | "jwt";
  grantTypes: string[];
  consumer: AppConsumerSpec | null;
}

interface PublicAppSpec {
  type: "public";
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  outputPath: string;
  accessTokenType: "bearer" | "jwt";
  grantTypes: string[];
}

export interface SamlAppSpec {
  metadataUrl: string;
}

interface OrgDomain {
  domainName: string;
  isVerified: boolean;
  isPrimary: boolean;
}

interface ZitadelUser {
  id: string;
  userName: string;
  human?: {
    email?: {
      email: string;
    };
  };
}

enum PasswordlessType {
  NotAllowed = "PASSWORDLESS_TYPE_NOT_ALLOWED",
  Allowed = "PASSWORDLESS_TYPE_ALLOWED",
}

type ProtoDuration = `${number}s`;

// Proto3 JSON leaves out every field at its default value, so a false
// boolean arrives as a missing field.
interface LoginPolicyResponse {
  allowUsernamePassword?: boolean;
  allowRegister?: boolean;
  allowExternalIdp?: boolean;
  forceMfa?: boolean;
  forceMfaLocalOnly?: boolean;
  passwordlessType?: PasswordlessType;
  hidePasswordReset?: boolean;
  ignoreUnknownUsernames?: boolean;
  defaultRedirectUri?: string;
  passwordCheckLifetime?: ProtoDuration;
  externalLoginCheckLifetime?: ProtoDuration;
  mfaInitSkipLifetime?: ProtoDuration;
  secondFactorCheckLifetime?: ProtoDuration;
  multiFactorCheckLifetime?: ProtoDuration;
  allowDomainDiscovery?: boolean;
  disableLoginWithEmail?: boolean;
  disableLoginWithPhone?: boolean;
}

interface UpdateLoginPolicyRequest {
  allowUsernamePassword: boolean;
  allowRegister: boolean;
  allowExternalIdp: boolean;
  forceMfa: boolean;
  forceMfaLocalOnly: boolean;
  passwordlessType?: PasswordlessType;
  hidePasswordReset: boolean;
  ignoreUnknownUsernames: boolean;
  defaultRedirectUri?: string;
  passwordCheckLifetime?: ProtoDuration;
  externalLoginCheckLifetime?: ProtoDuration;
  mfaInitSkipLifetime?: ProtoDuration;
  secondFactorCheckLifetime?: ProtoDuration;
  multiFactorCheckLifetime?: ProtoDuration;
  allowDomainDiscovery: boolean;
  disableLoginWithEmail: boolean;
  disableLoginWithPhone: boolean;
}

function buildLoginPolicyUpdate(
  current: LoginPolicyResponse,
  overrides: Partial<UpdateLoginPolicyRequest>,
): UpdateLoginPolicyRequest {
  return {
    allowUsernamePassword: current.allowUsernamePassword ?? false,
    allowRegister: current.allowRegister ?? false,
    allowExternalIdp: current.allowExternalIdp ?? false,
    forceMfa: current.forceMfa ?? false,
    forceMfaLocalOnly: current.forceMfaLocalOnly ?? false,
    passwordlessType: current.passwordlessType,
    hidePasswordReset: current.hidePasswordReset ?? false,
    ignoreUnknownUsernames: current.ignoreUnknownUsernames ?? false,
    defaultRedirectUri: current.defaultRedirectUri,
    passwordCheckLifetime: current.passwordCheckLifetime,
    externalLoginCheckLifetime: current.externalLoginCheckLifetime,
    mfaInitSkipLifetime: current.mfaInitSkipLifetime,
    secondFactorCheckLifetime: current.secondFactorCheckLifetime,
    multiFactorCheckLifetime: current.multiFactorCheckLifetime,
    allowDomainDiscovery: current.allowDomainDiscovery ?? false,
    disableLoginWithEmail: current.disableLoginWithEmail ?? false,
    disableLoginWithPhone: current.disableLoginWithPhone ?? false,
    ...overrides,
  };
}

// Proto3 JSON leaves out a zero duration, so a missing duration is zero
// seconds.
function readProtoDurationSeconds(duration: ProtoDuration | undefined): number {
  return duration === undefined ? 0 : Number(duration.slice(0, -1));
}

function buildDeclaredLoginPolicyUpdate(
  current: LoginPolicyResponse,
  { mfaInitSkipLifetime, ...switches }: DesiredState["policies"]["loginPolicy"] | OrgLoginPolicySpec,
): UpdateLoginPolicyRequest {
  const keepsMfaInitSkipLifetime = mfaInitSkipLifetime === null ||
    readProtoDurationSeconds(mfaInitSkipLifetime) === readProtoDurationSeconds(current.mfaInitSkipLifetime);
  return buildLoginPolicyUpdate(current, keepsMfaInitSkipLifetime ? switches : { ...switches, mfaInitSkipLifetime });
}

enum IdpOwnerType {
  Org = "IDP_OWNER_TYPE_ORG",
}

enum ZitadelProviderType {
  GenericOidc = "PROVIDER_TYPE_OIDC",
  OAuth = "PROVIDER_TYPE_OAUTH",
  Google = "PROVIDER_TYPE_GOOGLE",
  GitLab = "PROVIDER_TYPE_GITLAB",
  GitLabSelfHosted = "PROVIDER_TYPE_GITLAB_SELF_HOSTED",
  GitHub = "PROVIDER_TYPE_GITHUB",
  GitHubEnterprise = "PROVIDER_TYPE_GITHUB_ES",
  AzureAd = "PROVIDER_TYPE_AZURE_AD",
  Apple = "PROVIDER_TYPE_APPLE",
}

enum ZitadelProviderEndpoint {
  GenericOidc = "generic_oidc",
  OAuth = "oauth",
  Google = "google",
  GitLab = "gitlab",
  GitLabSelfHosted = "gitlab_self_hosted",
  GitHub = "github",
  GitHubEnterprise = "github_es",
  AzureAd = "azure",
  Apple = "apple",
}

interface OrgIdentityProvider {
  id: string;
  name: string;
  type: string;
  owner: string;
}

interface IdentityProviderOptions {
  isLinkingAllowed: boolean;
  isCreationAllowed: boolean;
  isAutoCreation: boolean;
  isAutoUpdate: boolean;
}

interface ClientSecretCredentials {
  clientId: string;
  clientSecret: string;
}

interface PrivateKeyCredentials {
  clientId: string;
  privateKey: string;
}

interface IdentityProviderRequestFieldsByEndpoint {
  [ZitadelProviderEndpoint.GenericOidc]: ClientSecretCredentials & {
    issuer: string;
    isIdTokenMapping: boolean;
    usePkce: boolean;
  };
  [ZitadelProviderEndpoint.OAuth]: ClientSecretCredentials & OAuthEndpoints & { idAttribute: string; usePkce: boolean };
  [ZitadelProviderEndpoint.Google]: ClientSecretCredentials;
  [ZitadelProviderEndpoint.GitLab]: ClientSecretCredentials;
  [ZitadelProviderEndpoint.GitLabSelfHosted]: ClientSecretCredentials & { issuer: string };
  [ZitadelProviderEndpoint.GitHub]: ClientSecretCredentials;
  [ZitadelProviderEndpoint.GitHubEnterprise]: ClientSecretCredentials & OAuthEndpoints;
  [ZitadelProviderEndpoint.AzureAd]: ClientSecretCredentials & { tenant: { tenantId: string }; emailVerified: boolean };
  [ZitadelProviderEndpoint.Apple]: PrivateKeyCredentials & { teamId: string; keyId: string };
}

type IdentityProviderRequestOfEndpoint<E extends ZitadelProviderEndpoint> =
  & {
    name: string;
    scopes: string[];
    providerOptions: IdentityProviderOptions;
  }
  & IdentityProviderRequestFieldsByEndpoint[E];

type IdentityProviderRequest = {
  [E in ZitadelProviderEndpoint]: IdentityProviderRequestOfEndpoint<E>;
}[ZitadelProviderEndpoint];

interface LoginPolicyIdpReference {
  idpId: string;
  ownerType: IdpOwnerType;
}

interface AddCustomLoginPolicyRequest extends UpdateLoginPolicyRequest {
  secondFactors: string[];
  multiFactors: string[];
  idps: LoginPolicyIdpReference[];
}

type JsonObject = { readonly [field: string]: unknown };

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

const PROTO_DURATION_PATTERN = /^\d+(\.\d+)?s$/;

function isProtoDuration(value: unknown): value is ProtoDuration {
  return typeof value === "string" && PROTO_DURATION_PATTERN.test(value);
}

function isPasswordlessType(value: unknown): value is PasswordlessType {
  return Object.values(PasswordlessType).some((type) => type === value);
}

function readObject(value: unknown, what: string): JsonObject {
  if (!isJsonObject(value)) throw new Error(`Zitadel returned ${what} that is not a JSON object`);
  return value;
}

function readString(object: JsonObject, field: string, what: string): string {
  const value = object[field];
  if (!isString(value)) throw new Error(`Zitadel returned ${what} without a string ${field}`);
  return value;
}

function readOptional<T>(
  object: JsonObject,
  field: string,
  what: string,
  isExpected: (value: unknown) => value is T,
): T | undefined {
  const value = object[field];
  if (value === undefined) return undefined;
  if (!isExpected(value)) throw new Error(`Zitadel returned ${what} with an unreadable ${field}`);
  return value;
}

function readOptionalList(object: JsonObject, field: string, what: string): readonly unknown[] {
  const value = object[field];
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`Zitadel returned ${what} whose ${field} is not a list`);
  return value;
}

function readOptionalStringList(object: JsonObject, field: string, what: string): string[] {
  return readOptionalList(object, field, what).map((item) => {
    if (!isString(item)) throw new Error(`Zitadel returned ${what} whose ${field} holds a non-string`);
    return item;
  });
}

function readListResult<T>(response: unknown, what: string, readItem: (item: unknown) => T): T[] {
  return readOptionalList(readObject(response, what), "result", what).map(readItem);
}

function readCreatedId(response: unknown, what: string): string {
  return readString(readObject(response, what), "id", what);
}

function readOrgIdentityProvider(value: unknown): OrgIdentityProvider {
  const what = "an identity provider";
  const provider = readObject(value, what);
  return {
    id: readString(provider, "id", what),
    name: readString(provider, "name", what),
    type: readString(provider, "type", what),
    owner: readString(provider, "owner", what),
  };
}

function readLoginPolicy(policy: JsonObject): LoginPolicyResponse {
  const what = "a login policy";
  const flag = (field: string) => readOptional(policy, field, what, isBoolean);
  const duration = (field: string) => readOptional(policy, field, what, isProtoDuration);
  return {
    allowUsernamePassword: flag("allowUsernamePassword"),
    allowRegister: flag("allowRegister"),
    allowExternalIdp: flag("allowExternalIdp"),
    forceMfa: flag("forceMfa"),
    forceMfaLocalOnly: flag("forceMfaLocalOnly"),
    passwordlessType: readOptional(policy, "passwordlessType", what, isPasswordlessType),
    hidePasswordReset: flag("hidePasswordReset"),
    ignoreUnknownUsernames: flag("ignoreUnknownUsernames"),
    defaultRedirectUri: readOptional(policy, "defaultRedirectUri", what, isString),
    passwordCheckLifetime: duration("passwordCheckLifetime"),
    externalLoginCheckLifetime: duration("externalLoginCheckLifetime"),
    mfaInitSkipLifetime: duration("mfaInitSkipLifetime"),
    secondFactorCheckLifetime: duration("secondFactorCheckLifetime"),
    multiFactorCheckLifetime: duration("multiFactorCheckLifetime"),
    allowDomainDiscovery: flag("allowDomainDiscovery"),
    disableLoginWithEmail: flag("disableLoginWithEmail"),
    disableLoginWithPhone: flag("disableLoginWithPhone"),
  };
}

export class ZitadelClient {
  constructor(
    private apiUrl: string,
    private token: string,
  ) {}

  private authHeaders(orgId?: string): Record<string, string> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.token}` };
    // Management-API calls operate on the token's org unless overridden;
    // needed to configure a freshly created org.
    if (orgId) headers["x-zitadel-orgid"] = orgId;
    return headers;
  }

  private async request(
    method: string,
    path: string,
    body?: unknown,
    orgId?: string,
  ): Promise<unknown> {
    const resp = await fetch(`${this.apiUrl}${path}`, {
      method,
      headers: { ...this.authHeaders(orgId), "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });

    const text = await resp.text();
    if (!resp.ok) {
      if (resp.status === 400 && text.includes('"code":9')) {
        console.log(`${method} ${path}: already up to date`);
        return text ? JSON.parse(text) : {};
      }
      throw new Error(`${method} ${path} → ${resp.status}: ${text}`);
    }
    return text ? JSON.parse(text) : {};
  }

  async listOrgDomains(orgId?: string): Promise<OrgDomain[]> {
    const resp = (await this.request(
      "POST",
      "/management/v1/orgs/me/domains/_search",
      {},
      orgId,
    )) as {
      result?: OrgDomain[];
    };
    return resp.result ?? [];
  }

  async addOrgDomain(domain: string, orgId?: string): Promise<void> {
    await this.request("POST", "/management/v1/orgs/me/domains", { domain }, orgId);
  }

  async setPrimaryOrgDomain(domain: string, orgId?: string): Promise<void> {
    await this.request(
      "POST",
      `/management/v1/orgs/me/domains/${domain}/_set_primary`,
      {},
      orgId,
    );
  }

  async createHumanUser(
    username: string,
    displayName: string,
    email: string,
    password: string,
  ): Promise<void> {
    await this.request("POST", "/management/v1/users/human", {
      userName: username,
      profile: { firstName: displayName, lastName: displayName, displayName },
      // Both of these are what keep the account out of "Initial" state: an
      // account is sent an initialization email if its address is unverified
      // OR no password is set. Nothing is going to click a confirmation link
      // for an account the deployment created for itself — and worse, that
      // mail is addressed to a mailbox that does not exist yet.
      //
      // The field is `initialPassword`; a plain `password` is ignored, which
      // leaves the account passwordless and therefore Initial.
      email: { email, isEmailVerified: true },
      initialPassword: password,
    });
  }

  // Renaming invalidates the account's active tokens and sessions, which is
  // why this is only ever done to accounts the deployment declares itself.
  async updateUserName(userId: string, userName: string): Promise<void> {
    await this.request("PUT", `/v2/users/human/${userId}`, { username: userName });
  }

  async createOrg(name: string): Promise<string> {
    // AddOrg lives in the management API; POST /admin/v1/orgs does not
    // exist (admin v1 only offers the deprecated _setup combo).
    const resp = (await this.request("POST", "/management/v1/orgs", { name })) as {
      id: string;
    };
    return resp.id;
  }

  async listOrgs(): Promise<{ id: string; name: string; primaryDomain?: string }[]> {
    const resp = (await this.request("POST", "/admin/v1/orgs/_search", {})) as {
      result?: { id: string; name: string; primaryDomain?: string }[];
    };
    return resp.result ?? [];
  }

  async createProjectGrant(
    projectId: string,
    grantedOrgId: string,
    roleKeys: string[],
  ): Promise<void> {
    await this.request("POST", `/management/v1/projects/${projectId}/grants`, {
      grantedOrgId,
      roleKeys,
    });
  }

  async listProjectGrants(projectId: string): Promise<{ grantedOrgId: string }[]> {
    const resp = (await this.request("POST", `/management/v1/projects/${projectId}/grants/_search`, {})) as {
      result?: { grantedOrgId: string }[];
    };
    return resp.result ?? [];
  }

  async getDomainPolicy(): Promise<Record<string, unknown>> {
    const resp = (await this.request("GET", "/admin/v1/policies/domain")) as {
      policy: Record<string, unknown>;
    };
    return resp.policy;
  }

  async updateDomainPolicy(policy: Record<string, unknown>): Promise<void> {
    await this.request("PUT", "/admin/v1/policies/domain", policy);
  }

  async getSecurityPolicy(): Promise<Record<string, unknown>> {
    const resp = (await this.request("GET", "/admin/v1/policies/security")) as {
      policy?: Record<string, unknown>;
    };
    return resp.policy ?? {};
  }

  async updateSecurityPolicy(policy: Record<string, unknown>): Promise<void> {
    await this.request("PUT", "/admin/v1/policies/security", policy);
  }

  async getInstanceFeatures(): Promise<Record<string, { enabled?: boolean }>> {
    return (await this.request("GET", "/v2/features/instance")) as Record<
      string,
      { enabled?: boolean }
    >;
  }

  // Only the fields present are touched, so this never disturbs features it
  // does not name.
  async setInstanceFeatures(features: Record<string, boolean>): Promise<void> {
    await this.request("PUT", "/v2/features/instance", features);
  }

  async searchIamMembers(): Promise<{ userId: string; roles: string[] }[]> {
    const resp = (await this.request("POST", "/admin/v1/members/_search", {
      query: { limit: 100 },
    })) as { result?: { userId: string; roles?: string[] }[] };
    return (resp.result ?? []).map((m) => ({ userId: m.userId, roles: m.roles ?? [] }));
  }

  async addIamMember(userId: string, roles: string[]): Promise<void> {
    await this.request("POST", "/admin/v1/members", { userId, roles });
  }

  async updateIamMember(userId: string, roles: string[]): Promise<void> {
    await this.request("PUT", `/admin/v1/members/${userId}`, { roles });
  }

  async getLoginPolicy(): Promise<LoginPolicyResponse> {
    const what = "a login policy";
    const response = readObject(await this.request("GET", "/admin/v1/policies/login"), what);
    return readLoginPolicy(readObject(response.policy, what));
  }

  async updateLoginPolicy(policy: UpdateLoginPolicyRequest): Promise<void> {
    await this.request("PUT", "/admin/v1/policies/login", policy);
  }

  async searchProjects(name: string): Promise<{ id: string; name: string }[]> {
    const resp = (await this.request("POST", "/management/v1/projects/_search", {
      queries: [{ nameQuery: { name, method: "TEXT_QUERY_METHOD_EQUALS" } }],
    })) as { result?: { id: string; name: string }[] };
    return resp.result ?? [];
  }

  async createProject(name: string): Promise<string> {
    const resp = (await this.request("POST", "/management/v1/projects", {
      name,
      projectRoleAssertion: true,
    })) as { id: string };
    return resp.id;
  }

  async getProject(id: string): Promise<{ name: string; projectRoleAssertion?: boolean }> {
    const resp = (await this.request("GET", `/management/v1/projects/${id}`)) as {
      project: { name: string; projectRoleAssertion?: boolean };
    };
    return resp.project;
  }

  async updateProject(id: string, settings: { name: string; projectRoleAssertion: boolean }): Promise<void> {
    await this.request("PUT", `/management/v1/projects/${id}`, settings);
  }

  async searchApps(
    projectId: string,
    name: string,
  ): Promise<{
    id: string;
    name: string;
    oidcConfig?: {
      clientId: string;
      redirectUris?: string[];
      postLogoutRedirectUris?: string[];
      accessTokenType?: string;
    };
  }[]> {
    const resp = (await this.request(
      "POST",
      `/management/v1/projects/${projectId}/apps/_search`,
      { queries: [{ nameQuery: { name, method: "TEXT_QUERY_METHOD_EQUALS" } }] },
    )) as {
      result?: {
        id: string;
        name: string;
        oidcConfig?: {
          clientId: string;
          redirectUris?: string[];
          postLogoutRedirectUris?: string[];
          accessTokenType?: string;
        };
      }[];
    };
    return resp.result ?? [];
  }

  async createOIDCApp(
    projectId: string,
    app: {
      name: string;
      redirectUris: string[];
      postLogoutRedirectUris?: string[];
      responseTypes: string[];
      grantTypes: string[];
      appType: string;
      authMethodType: string;
      accessTokenRoleAssertion?: boolean;
      idTokenRoleAssertion?: boolean;
      accessTokenType?: string;
    },
  ): Promise<{ clientId: string; clientSecret: string }> {
    const resp = (await this.request(
      "POST",
      `/management/v1/projects/${projectId}/apps/oidc`,
      app,
    )) as { clientId: string; clientSecret: string };
    return { clientId: resp.clientId, clientSecret: resp.clientSecret };
  }

  async regenerateClientSecret(projectId: string, appId: string): Promise<string> {
    const resp = (await this.request(
      "POST",
      `/management/v1/projects/${projectId}/apps/${appId}/oidc_config/_generate_client_secret`,
      {},
    )) as { clientSecret: string };
    return resp.clientSecret;
  }

  async updateOIDCAppConfig(
    projectId: string,
    appId: string,
    config: {
      redirectUris: string[];
      postLogoutRedirectUris?: string[];
      responseTypes: string[];
      grantTypes: string[];
      appType: string;
      authMethodType: string;
      accessTokenRoleAssertion?: boolean;
      idTokenRoleAssertion?: boolean;
      accessTokenType?: string;
    },
  ): Promise<void> {
    await this.request(
      "PUT",
      `/management/v1/projects/${projectId}/apps/${appId}/oidc_config`,
      config,
    );
  }

  async createSAMLApp(projectId: string, app: { name: string; metadataUrl: string }): Promise<void> {
    await this.request("POST", `/management/v1/projects/${projectId}/apps/saml`, app);
  }

  async updateSAMLAppConfig(projectId: string, appId: string, config: { metadataUrl: string }): Promise<void> {
    await this.request(
      "PUT",
      `/management/v1/projects/${projectId}/apps/${appId}/saml_config`,
      config,
    );
  }

  async searchUsers(): Promise<ZitadelUser[]> {
    const resp = (await this.request("POST", "/management/v1/users/_search", {})) as {
      result?: ZitadelUser[];
    };
    return resp.result ?? [];
  }

  async updateUserEmail(userId: string, email: string): Promise<void> {
    await this.request("POST", `/v2/users/${userId}/email`, {
      email,
      isVerified: true,
    });
  }

  async addProjectRole(projectId: string, roleKey: string, displayName: string): Promise<void> {
    await this.request("POST", `/management/v1/projects/${projectId}/roles`, {
      roleKey,
      displayName,
    });
  }

  async searchProjectRoles(projectId: string): Promise<{ key: string }[]> {
    const resp = (await this.request("POST", `/management/v1/projects/${projectId}/roles/_search`, {})) as {
      result?: { key: string }[];
    };
    return resp.result ?? [];
  }

  async searchUserGrants(userId: string, projectId: string): Promise<{ id: string; roleKeys: string[] }[]> {
    const resp = (await this.request("POST", "/management/v1/users/grants/_search", {
      queries: [
        { userIdQuery: { userId } },
        { projectIdQuery: { projectId } },
      ],
    })) as { result?: { id: string; roleKeys: string[] }[] };
    return resp.result ?? [];
  }

  async createUserGrant(userId: string, projectId: string, roleKeys: string[]): Promise<void> {
    await this.request("POST", `/management/v1/users/${userId}/grants`, {
      projectId,
      roleKeys,
    });
  }

  async updateUserGrant(userId: string, grantId: string, roleKeys: string[]): Promise<void> {
    await this.request("PUT", `/management/v1/users/${userId}/grants/${grantId}`, {
      roleKeys,
    });
  }

  async getPrivacyPolicy(): Promise<{ tosLink?: string; privacyLink?: string; helpLink?: string }> {
    const resp = (await this.request("GET", "/admin/v1/policies/privacy")) as {
      policy: { tosLink?: string; privacyLink?: string; helpLink?: string };
    };
    return resp.policy;
  }

  async updatePrivacyPolicy(policy: { tosLink?: string; privacyLink?: string; helpLink?: string }): Promise<void> {
    await this.request("PUT", "/admin/v1/policies/privacy", policy);
  }

  // Instance-level settings (admin API)

  async getPasswordComplexityPolicy(): Promise<Record<string, unknown>> {
    const resp = (await this.request("GET", "/admin/v1/policies/password/complexity")) as { policy: Record<string, unknown> };
    return resp.policy;
  }

  async updatePasswordComplexityPolicy(policy: PasswordComplexityPolicy): Promise<void> {
    await this.request("PUT", "/admin/v1/policies/password/complexity", {
      minLength: policy.minLength,
      hasUppercase: policy.hasUppercase,
      hasLowercase: policy.hasLowercase,
      hasNumber: policy.hasNumber,
      hasSymbol: policy.hasSymbol,
    });
  }

  async getLabelPolicy(): Promise<Record<string, unknown>> {
    const resp = (await this.request("GET", "/admin/v1/policies/label")) as { policy: Record<string, unknown> };
    return resp.policy;
  }

  async updateLabelPolicy(policy: LabelPolicy): Promise<void> {
    await this.request("PUT", "/admin/v1/policies/label", {
      primaryColor: policy.primaryColor,
      backgroundColor: policy.backgroundColor,
      warnColor: policy.warnColor,
      fontColor: policy.fontColor,
      primaryColorDark: policy.primaryColorDark,
      backgroundColorDark: policy.backgroundColorDark,
      warnColorDark: policy.warnColorDark,
      fontColorDark: policy.fontColorDark,
      hideLoginNameSuffix: policy.hideLoginNameSuffix,
      disableWatermark: policy.disableWatermark,
      themeMode: policy.themeMode,
    });
  }

  async activateLabelPolicy(): Promise<void> {
    await this.request("POST", "/admin/v1/policies/label/_activate", {});
  }

  async uploadAsset(path: string, filePath: string, orgId?: string): Promise<void> {
    const data = await Deno.readFile(filePath);
    const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
    const mimeTypes: Record<string, string> = {
      png: "image/png",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      svg: "image/svg+xml",
      gif: "image/gif",
      webp: "image/webp",
      ttf: "font/ttf",
      otf: "font/otf",
      woff: "font/woff",
      woff2: "font/woff2",
    };
    const contentType = mimeTypes[ext] ?? "image/png";
    const filename = filePath.split("/").pop() ?? "logo";

    const form = new FormData();
    form.append("file", new File([data], filename, { type: contentType }));

    const resp = await fetch(`${this.apiUrl}${path}`, {
      method: "POST",
      headers: this.authHeaders(orgId),
      body: form,
    });
    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`POST ${path} → ${resp.status}: ${text}`);
    }
  }

  async setDefaultLanguage(language: string): Promise<void> {
    await this.request("PUT", `/admin/v1/languages/default/${language}`, {});
  }

  async setRestrictions(body: Record<string, unknown>): Promise<void> {
    await this.request("PUT", "/admin/v1/restrictions", body);
  }

  async updateOIDCSettings(settings: {
    accessTokenLifetime: string;
    idTokenLifetime: string;
    refreshTokenExpiration: string;
    refreshTokenIdleExpiration: string;
  }): Promise<void> {
    await this.request("PUT", "/admin/v1/settings/oidc", settings);
  }

  async updateSecretGenerator(generatorType: string, config: SecretGeneratorConfig): Promise<void> {
    await this.request("PUT", `/admin/v1/secretgenerators/${generatorType}`, {
      generatorType,
      length: config.length,
      expiry: `${config.expirySeconds}s`,
      includeLowerLetters: config.includeLowerLetters,
      includeUpperLetters: config.includeUpperLetters,
      includeDigits: config.includeDigits,
      includeSymbols: config.includeSymbols,
    });
  }

  // Org-level settings (management API)

  async getOrgPasswordComplexityPolicy(orgId: string): Promise<{ policy: Record<string, unknown> }> {
    const resp = (await this.request("GET", "/management/v1/policies/password/complexity", undefined, orgId)) as {
      policy: Record<string, unknown>;
    };
    return { policy: resp.policy };
  }

  async addCustomPasswordComplexityPolicy(policy: PasswordComplexityPolicy, orgId: string): Promise<void> {
    await this.request("POST", "/management/v1/policies/password/complexity", {
      minLength: policy.minLength,
      hasUppercase: policy.hasUppercase,
      hasLowercase: policy.hasLowercase,
      hasNumber: policy.hasNumber,
      hasSymbol: policy.hasSymbol,
    }, orgId);
  }

  async updateCustomPasswordComplexityPolicy(policy: PasswordComplexityPolicy, orgId: string): Promise<void> {
    await this.request("PUT", "/management/v1/policies/password/complexity", {
      minLength: policy.minLength,
      hasUppercase: policy.hasUppercase,
      hasLowercase: policy.hasLowercase,
      hasNumber: policy.hasNumber,
      hasSymbol: policy.hasSymbol,
    }, orgId);
  }

  async getOrgLabelPolicy(orgId: string): Promise<{ policy: Record<string, unknown> }> {
    const resp = (await this.request("GET", "/management/v1/policies/label", undefined, orgId)) as {
      policy: Record<string, unknown>;
    };
    return { policy: resp.policy };
  }

  async addCustomLabelPolicy(policy: LabelPolicy, orgId: string): Promise<void> {
    await this.request("POST", "/management/v1/policies/label", {
      primaryColor: policy.primaryColor,
      backgroundColor: policy.backgroundColor,
      warnColor: policy.warnColor,
      fontColor: policy.fontColor,
      primaryColorDark: policy.primaryColorDark,
      backgroundColorDark: policy.backgroundColorDark,
      warnColorDark: policy.warnColorDark,
      fontColorDark: policy.fontColorDark,
      hideLoginNameSuffix: policy.hideLoginNameSuffix,
      disableWatermark: policy.disableWatermark,
      themeMode: policy.themeMode,
    }, orgId);
  }

  async updateCustomLabelPolicy(policy: LabelPolicy, orgId: string): Promise<void> {
    await this.request("PUT", "/management/v1/policies/label", {
      primaryColor: policy.primaryColor,
      backgroundColor: policy.backgroundColor,
      warnColor: policy.warnColor,
      fontColor: policy.fontColor,
      primaryColorDark: policy.primaryColorDark,
      backgroundColorDark: policy.backgroundColorDark,
      warnColorDark: policy.warnColorDark,
      fontColorDark: policy.fontColorDark,
      hideLoginNameSuffix: policy.hideLoginNameSuffix,
      disableWatermark: policy.disableWatermark,
      themeMode: policy.themeMode,
    }, orgId);
  }

  async activateCustomLabelPolicy(orgId: string): Promise<void> {
    await this.request("POST", "/management/v1/policies/label/_activate", {}, orgId);
  }

  async listOrgIdentityProviders(orgId: string): Promise<OrgIdentityProvider[]> {
    const response = await this.request("POST", "/management/v1/idps/templates/_search", {
      queries: [{ ownerTypeQuery: { ownerType: IdpOwnerType.Org } }],
    }, orgId);
    return readListResult(response, "an identity provider list", readOrgIdentityProvider);
  }

  async addOrgIdentityProvider(
    orgId: string,
    endpoint: ZitadelProviderEndpoint,
    provider: IdentityProviderRequest,
  ): Promise<string> {
    const response = await this.request("POST", `/management/v1/idps/${endpoint}`, provider, orgId);
    return readCreatedId(response, `a created ${endpoint} identity provider`);
  }

  async updateOrgIdentityProvider(
    orgId: string,
    endpoint: ZitadelProviderEndpoint,
    id: string,
    provider: IdentityProviderRequest,
  ): Promise<void> {
    await this.request("PUT", `/management/v1/idps/${endpoint}/${id}`, provider, orgId);
  }

  async getOrgLoginPolicy(orgId: string): Promise<{ policy: LoginPolicyResponse; isDefault: boolean }> {
    const what = "a login policy";
    const response = readObject(await this.request("GET", "/management/v1/policies/login", undefined, orgId), what);
    const policy = readObject(response.policy, what);
    const isDefault = readOptional(response, "isDefault", what, isBoolean) ??
      readOptional(policy, "isDefault", what, isBoolean) ??
      false;
    return { policy: readLoginPolicy(policy), isDefault };
  }

  async listOrgLoginPolicySecondFactors(orgId: string): Promise<string[]> {
    const what = "a second factor list";
    const response = await this.request("POST", "/management/v1/policies/login/second_factors/_search", {}, orgId);
    return readOptionalStringList(readObject(response, what), "result", what);
  }

  async listOrgLoginPolicyMultiFactors(orgId: string): Promise<string[]> {
    const what = "a multi-factor list";
    const response = await this.request("POST", "/management/v1/policies/login/auth_factors/_search", {}, orgId);
    return readOptionalStringList(readObject(response, what), "result", what);
  }

  async addCustomOrgLoginPolicy(orgId: string, policy: AddCustomLoginPolicyRequest): Promise<void> {
    await this.request("POST", "/management/v1/policies/login", policy, orgId);
  }

  async updateCustomOrgLoginPolicy(orgId: string, policy: UpdateLoginPolicyRequest): Promise<void> {
    await this.request("PUT", "/management/v1/policies/login", policy, orgId);
  }

  async listOrgLoginPolicyIdps(orgId: string): Promise<{ idpId: string }[]> {
    const what = "a login policy identity provider list";
    const response = await this.request("POST", "/management/v1/policies/login/idps/_search", {}, orgId);
    return readListResult(response, what, (link) => ({ idpId: readString(readObject(link, what), "idpId", what) }));
  }

  async addIdpToOrgLoginPolicy(orgId: string, idpId: string): Promise<void> {
    const link: LoginPolicyIdpReference = { idpId, ownerType: IdpOwnerType.Org };
    await this.request("POST", "/management/v1/policies/login/idps", link, orgId);
  }

  async removeIdpFromOrgLoginPolicy(orgId: string, idpId: string): Promise<void> {
    await this.request("DELETE", `/management/v1/policies/login/idps/${idpId}`, undefined, orgId);
  }

  // Actions v1 API

  async listActions(): Promise<{
    id: string;
    name: string;
    script: string;
    state: string;
    timeout: string;
    allowedToFail: boolean;
  }[]> {
    const resp = (await this.request("POST", "/management/v1/actions/_search", {})) as {
      result?: {
        id: string;
        name: string;
        script: string;
        state: string;
        timeout: string;
        allowedToFail: boolean;
      }[];
    };
    return resp.result ?? [];
  }

  async createAction(action: {
    name: string;
    script: string;
    timeout: string;
    allowedToFail: boolean;
  }): Promise<string> {
    const resp = (await this.request("POST", "/management/v1/actions", action)) as { id: string };
    return resp.id;
  }

  async updateAction(id: string, action: {
    name: string;
    script: string;
    timeout: string;
    allowedToFail: boolean;
  }): Promise<void> {
    await this.request("PUT", `/management/v1/actions/${id}`, action);
  }

  async getFlow(flowType: string): Promise<{
    triggerActions: {
      triggerType: { id: string };
      actions: { id: string; name: string }[];
    }[];
  }> {
    const resp = (await this.request("GET", `/management/v1/flows/${flowType}`)) as {
      flow?: {
        triggerActions?: {
          triggerType: { id: string };
          actions: { id: string; name: string }[];
        }[];
      };
    };
    return {
      triggerActions: resp.flow?.triggerActions ?? [],
    };
  }

  async setTriggerActions(flowType: string, triggerType: string, actionIds: string[]): Promise<void> {
    await this.request("POST", `/management/v1/flows/${flowType}/trigger/${triggerType}`, {
      actionIds,
    });
  }
}

function zitadelAccessTokenType(t: "bearer" | "jwt"): string {
  return t === "jwt" ? "OIDC_TOKEN_TYPE_JWT" : "OIDC_TOKEN_TYPE_BEARER";
}

const GRANT_TYPES: Record<string, string> = {
  "authorization-code": "OIDC_GRANT_TYPE_AUTHORIZATION_CODE",
  "implicit": "OIDC_GRANT_TYPE_IMPLICIT",
  "refresh-token": "OIDC_GRANT_TYPE_REFRESH_TOKEN",
  "device-code": "OIDC_GRANT_TYPE_DEVICE_CODE",
  "token-exchange": "OIDC_GRANT_TYPE_TOKEN_EXCHANGE",
};

function zitadelGrantTypes(names: string[]): string[] {
  return names.map((name) => {
    const value = GRANT_TYPES[name];
    if (!value) throw new Error(`Unknown grant type: ${name}`);
    return value;
  });
}

async function waitForApi(client: ZitadelClient): Promise<void> {
  for (;;) {
    try {
      await client.listOrgDomains();
      return;
    } catch (e) {
      console.log(`Management API not ready (${e instanceof Error ? e.message : e}), retrying in 2s...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function convergeOrgDomain(
  client: ZitadelClient,
  primaryDomain: string,
): Promise<void> {
  const domains = await client.listOrgDomains();
  const existing = domains.find((d) => d.domainName === primaryDomain);

  if (!existing) {
    console.log(`Adding org domain: ${primaryDomain}`);
    await client.addOrgDomain(primaryDomain);
    console.log(`Setting primary domain: ${primaryDomain}`);
    await client.setPrimaryOrgDomain(primaryDomain);
    return;
  }

  if (!existing.isPrimary) {
    console.log(`Setting primary domain: ${primaryDomain}`);
    await client.setPrimaryOrgDomain(primaryDomain);
    return;
  }

  console.log(`Org domain already converged: ${primaryDomain}`);
}

async function convergeOrgs(
  client: ZitadelClient,
  orgDomains: string[],
): Promise<Map<string, string>> {
  const orgMap = new Map<string, string>();
  const existingOrgs = await client.listOrgs();

  // An org "belongs" to a domain key when it carries that domain — in any
  // position, not just primary. Orgs predating the orgDomains rework are
  // named freely and must be adopted, never duplicated: creating a
  // lookalike org would silently split users and grants.
  const domainOwners = new Map<string, string>();
  for (const org of existingOrgs) {
    for (const d of await client.listOrgDomains(org.id)) {
      if (!domainOwners.has(d.domainName)) {
        domainOwners.set(d.domainName, org.id);
      }
    }
  }

  for (const domain of orgDomains) {
    const existingId = domainOwners.get(domain) ??
      existingOrgs.find((o) => o.primaryDomain === domain || o.name === domain)?.id;
    if (existingId) {
      console.log(`Org already exists: ${domain} (${existingId})`);
      orgMap.set(domain, existingId);
      continue;
    }

    console.log(`Creating org: ${domain}`);
    const orgId = await client.createOrg(domain);
    await client.addOrgDomain(domain, orgId);
    await client.setPrimaryOrgDomain(domain, orgId);
    console.log(`Created org: ${domain} (${orgId})`);
    orgMap.set(domain, orgId);
  }

  return orgMap;
}

async function convergeProjectGrants(
  client: ZitadelClient,
  projectId: string,
  grantedOrgIds: string[],
  roleKeys: string[],
): Promise<void> {
  const existing = await client.listProjectGrants(projectId);
  const existingOrgIds = new Set(existing.map((g) => g.grantedOrgId));

  for (const orgId of grantedOrgIds) {
    if (existingOrgIds.has(orgId)) {
      console.log(`Project grant already exists: ${orgId}`);
      continue;
    }
    console.log(`Granting project to org: ${orgId}`);
    await client.createProjectGrant(projectId, orgId, roleKeys);
  }
}

async function convergeDomainPolicy(
  client: ZitadelClient,
  desired: DesiredState["policies"]["domainPolicy"],
): Promise<void> {
  const current = await client.getDomainPolicy();

  if (
    (current.userLoginMustBeDomain ?? false) === desired.userLoginMustBeDomain &&
    (current.validateOrgDomains ?? false) === desired.validateOrgDomains
  ) {
    console.log("Domain policy already converged");
    return;
  }

  console.log("Updating domain policy");
  await client.updateDomainPolicy({
    userLoginMustBeDomain: desired.userLoginMustBeDomain,
    validateOrgDomains: desired.validateOrgDomains,
  });
}

async function convergeSecurityPolicy(
  client: ZitadelClient,
  enableImpersonation: boolean,
): Promise<void> {
  const current = await client.getSecurityPolicy();

  if ((current.enableImpersonation ?? false) === enableImpersonation) {
    console.log("Security policy already converged");
    return;
  }

  console.log(`Setting enableImpersonation=${enableImpersonation}`);
  await client.updateSecurityPolicy({
    // Sent alongside because the update replaces the policy wholesale;
    // omitting them would silently clear whatever is configured.
    enableIframeEmbedding: current.enableIframeEmbedding ?? false,
    allowedOrigins: current.allowedOrigins ?? [],
    enableImpersonation,
  });
}

// Token exchange is still a beta feature, off by default, and gated
// separately from the security policy above: with the policy set, the
// impersonator role granted and the grant type on the app, the exchange
// still fails with Errors.TokenExchange.FeatureDisabled until this flag is
// on. Three places already had to agree; this is the fourth.
async function convergeTokenExchangeFeature(
  client: ZitadelClient,
  enabled: boolean,
): Promise<void> {
  if (!enabled) return;

  const current = await client.getInstanceFeatures();
  if (current.oidcTokenExchange?.enabled === true) {
    console.log("Token exchange feature already enabled");
    return;
  }

  console.log("Enabling the token exchange instance feature");
  await client.setInstanceFeatures({ oidcTokenExchange: true });
}

// Additive by construction. Zitadel's member update REPLACES the role list,
// so the desired roles are unioned with what the account already holds —
// writing them alone would strip IAM_OWNER from the operator's own account.
async function convergeAdminIamRoles(
  client: ZitadelClient,
  adminUsername: string,
  desiredRoles: string[],
): Promise<void> {
  if (desiredRoles.length === 0) return;

  const users = await client.searchUsers();
  const admin = users.find((u) => u.userName === adminUsername);
  if (!admin) {
    console.log(`Admin user "${adminUsername}" not found, skipping IAM roles`);
    return;
  }

  const members = await client.searchIamMembers();
  const existing = members.find((m) => m.userId === admin.id);

  if (!existing) {
    console.log(`Adding ${adminUsername} as IAM member: ${desiredRoles.join(", ")}`);
    await client.addIamMember(admin.id, desiredRoles);
    return;
  }

  const missing = desiredRoles.filter((r) => !existing.roles.includes(r));
  if (missing.length === 0) {
    console.log("Admin IAM roles already converged");
    return;
  }

  const merged = [...existing.roles, ...missing];
  console.log(`Adding IAM roles to ${adminUsername}: ${missing.join(", ")}`);
  await client.updateIamMember(admin.id, merged);
}

export async function convergeLoginPolicy(
  client: ZitadelClient,
  desired: DesiredState["policies"]["loginPolicy"],
): Promise<void> {
  const current = await client.getLoginPolicy();
  const update = buildDeclaredLoginPolicyUpdate(current, desired);
  if (isDeepStrictEqual(update, buildLoginPolicyUpdate(current, {}))) {
    console.log("Login policy already converged");
    return;
  }

  console.log(`Setting login policy: ${JSON.stringify(desired)}`);
  await client.updateLoginPolicy(update);
}

async function convergeUserEmails(
  client: ZitadelClient,
  primaryDomain: string,
): Promise<void> {
  const users = await client.searchUsers();

  for (const user of users) {
    if (!user.human?.email?.email) continue;

    const currentEmail = user.human.email.email;
    const atIdx = currentEmail.indexOf("@");
    if (atIdx < 0) continue;

    const currentDomain = currentEmail.substring(atIdx + 1);
    if (currentDomain === primaryDomain) continue;

    const localPart = currentEmail.substring(0, atIdx);
    const newEmail = `${localPart}@${primaryDomain}`;
    console.log(`Updating email for ${user.userName}: ${currentEmail} → ${newEmail}`);
    await client.updateUserEmail(user.id, newEmail);
  }

  console.log("User emails converged");
}

type ProjectClient = Pick<ZitadelClient, "searchProjects" | "getProject" | "updateProject" | "createProject">;

async function convergeProject(client: ProjectClient, name: string): Promise<string> {
  const projects = await client.searchProjects(name);

  if (projects.length > 0) {
    const id = projects[0].id;
    const project = await client.getProject(id);

    if (!project.projectRoleAssertion) {
      console.log(`Enabling projectRoleAssertion on: ${name} (${id})`);
      await client.updateProject(id, { name: project.name, projectRoleAssertion: true });
    } else {
      console.log(`Project already converged: ${name} (${id})`);
    }

    return id;
  }

  console.log(`Creating project: ${name}`);
  const id = await client.createProject(name);
  console.log(`Created project: ${name} (${id})`);
  return id;
}

async function ensureParentDir(path: string): Promise<void> {
  const slash = path.lastIndexOf("/");
  if (slash > 0) {
    await Deno.mkdir(path.slice(0, slash), { recursive: true });
  }
}

interface PasswdAccount {
  uid: number;
  gid: number;
}

interface CredentialFileAccess {
  mode: number;
  owner: PasswdAccount | null;
}

const OPERATOR_ONLY_ACCESS: CredentialFileAccess = { mode: 0o600, owner: null };

// Write a credential file atomically: create the temp file readable by its
// creator only, fsync it, hand it to its owner with its final mode, then
// rename into place. Zitadel cannot read a client secret back, so this file
// is the ONLY recoverable copy — a truncate-in-place write that is
// interrupted would destroy it, and the next converge run would see no
// stored secret and force-regenerate, silently invalidating every
// consumer's operator-carried copy. Mirrors what the operator-secrets daemon
// does for the same reason.
async function writeCredentialFile(
  path: string,
  contents: string,
  access: CredentialFileAccess,
): Promise<void> {
  await ensureParentDir(path);
  const tmp = `${path}.tmp.${Deno.pid}`;
  const file = await Deno.open(tmp, {
    write: true,
    createNew: true,
    mode: 0o600,
  });
  try {
    try {
      await file.write(new TextEncoder().encode(contents));
      await file.sync();
    } finally {
      file.close();
    }
    await Deno.chmod(tmp, access.mode);
    if (access.owner !== null) {
      await Deno.chown(tmp, access.owner.uid, access.owner.gid);
    }
    await Deno.rename(tmp, path);
  } catch (e) {
    await Deno.remove(tmp).catch(() => {});
    throw e;
  }
}

const PASSWD_FIELD_COUNT = 7;
const DECIMAL_ID_PATTERN = /^\d+$/;

function parsePasswdId(field: string | undefined): number | null {
  if (field === undefined || !DECIMAL_ID_PATTERN.test(field)) return null;
  const id = Number(field);
  return Number.isSafeInteger(id) ? id : null;
}

// Fields as specified by passwd(5): name:password:UID:GID:GECOS:directory:shell.
export function resolvePasswdUser(passwdText: string, user: string): PasswdAccount {
  const entries = passwdText
    .split("\n")
    .map((line) => line.split(":"))
    .filter(([name]) => name === user);
  const [fields, ...duplicates] = entries;
  if (fields === undefined) {
    throw new Error(`System account ${user} is not listed in /etc/passwd`);
  }
  if (duplicates.length > 0) {
    throw new Error(`System account ${user} is listed ${entries.length} times in /etc/passwd`);
  }
  const uid = parsePasswdId(fields[2]);
  const gid = parsePasswdId(fields[3]);
  if (fields.length !== PASSWD_FIELD_COUNT || uid === null || gid === null) {
    throw new Error(`The /etc/passwd entry of system account ${user} is malformed`);
  }
  return { uid, gid };
}

const ENV_FILE_SAFE_CLIENT_ID_PATTERN = /^[A-Za-z0-9@._-]+$/;

export async function writeAppConsumerCredentials(
  consumer: AppConsumerSpec,
  clientId: string,
  clientSecret: string,
): Promise<void> {
  if (!ENV_FILE_SAFE_CLIENT_ID_PATTERN.test(clientId)) {
    throw new Error(
      `Client ID ${JSON.stringify(clientId)} contains characters that cannot be written to ${consumer.clientIdEnvPath}`,
    );
  }
  const owner = resolvePasswdUser(await Deno.readTextFile("/etc/passwd"), consumer.user);
  const access: CredentialFileAccess = { mode: 0o400, owner };
  await writeCredentialFile(consumer.clientSecretPath, clientSecret, access);
  await writeCredentialFile(consumer.clientIdEnvPath, `${consumer.clientIdVar}=${clientId}\n`, access);
}

// Returns the CLIENT_SECRET previously written to `path`, but only if it
// still belongs to `clientId` — a recreated app gets a new client id, and
// its stale secret must not be handed back out.
async function readStoredClientSecret(
  path: string,
  clientId: string,
): Promise<string | null> {
  let text: string;
  try {
    text = await Deno.readTextFile(path);
  } catch (e) {
    // ONLY "the file is not there" means "nothing stored yet". Any other
    // failure — permissions, a transient I/O error, a directory in the
    // way — must fail the converge run loudly. Treating it as "absent"
    // would regenerate the client secret at Zitadel and overwrite the
    // still-good file, invalidating every consumer's copy until a human
    // re-enters the new value. This is the same error-vs-invalid
    // distinction operator-secrets is built around, applied on the
    // producing side.
    if (e instanceof Deno.errors.NotFound) {
      return null;
    }
    throw e;
  }

  const vars = new Map<string, string>();
  for (const line of text.split("\n")) {
    const eq = line.indexOf("=");
    if (eq > 0) {
      vars.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
    }
  }

  if (vars.get("CLIENT_ID") !== clientId) {
    return null;
  }
  const secret = vars.get("CLIENT_SECRET");
  return secret !== undefined && secret.length > 0 ? secret : null;
}

async function convergeConfidentialApp(
  client: ZitadelClient,
  projectId: string,
  appName: string,
  spec: ConfidentialAppSpec,
): Promise<void> {
  const apps = await client.searchApps(projectId, appName);

  let clientId: string;
  let clientSecret: string;
  let appId: string;

  if (apps.length > 0) {
    const app = apps[0];
    appId = app.id;
    clientId = app.oidcConfig!.clientId;
    // Zitadel cannot read a client secret back, so the only way to keep
    // converge idempotent is to reuse the one we stored last time.
    // Regenerating unconditionally would invalidate every consumer's copy
    // on each run.
    const stored = await readStoredClientSecret(spec.outputPath, clientId);
    if (stored !== null) {
      console.log(`OIDC app exists: ${appName}, keeping stored client secret`);
      clientSecret = stored;
    } else {
      console.log(
        `OIDC app exists: ${appName}, but no stored secret for client ${clientId} — ` +
          "regenerating; consumers of this credential must be updated",
      );
      clientSecret = await client.regenerateClientSecret(projectId, appId);
    }
  } else {
    console.log(`Creating OIDC app: ${appName}`);
    const creds = await client.createOIDCApp(projectId, {
      name: appName,
      redirectUris: spec.redirectUris,
      responseTypes: ["OIDC_RESPONSE_TYPE_CODE"],
      grantTypes: zitadelGrantTypes(spec.grantTypes),
      appType: "OIDC_APP_TYPE_WEB",
      authMethodType: "OIDC_AUTH_METHOD_TYPE_BASIC",
      accessTokenType: zitadelAccessTokenType(spec.accessTokenType),
    });
    clientId = creds.clientId;
    clientSecret = creds.clientSecret;
    console.log(`Created OIDC app: ${appName} (client_id: ${clientId})`);

    const newApps = await client.searchApps(projectId, appName);
    appId = newApps.length > 0 ? newApps[0].id : "";
  }

  if (appId) {
    try {
      await client.updateOIDCAppConfig(projectId, appId, {
        redirectUris: spec.redirectUris,
        responseTypes: ["OIDC_RESPONSE_TYPE_CODE"],
        grantTypes: zitadelGrantTypes(spec.grantTypes),
        appType: "OIDC_APP_TYPE_WEB",
        authMethodType: "OIDC_AUTH_METHOD_TYPE_BASIC",
        accessTokenRoleAssertion: true,
        idTokenRoleAssertion: true,
        accessTokenType: zitadelAccessTokenType(spec.accessTokenType),
      });
      console.log(`Enabled role assertions on: ${appName}`);
    } catch (e) {
      if (e instanceof Error && e.message.includes("No changes")) {
        console.log(`Role assertions already set on: ${appName}`);
      } else {
        throw e;
      }
    }
  }

  await writeCredentialFile(
    spec.outputPath,
    [
      `CLIENT_ID=${clientId}`,
      `CLIENT_SECRET=${clientSecret}`,
      "",
    ].join("\n"),
    OPERATOR_ONLY_ACCESS,
  );
  console.log(`Wrote OIDC client credentials to ${spec.outputPath}`);

  if (spec.consumer !== null) {
    await writeAppConsumerCredentials(spec.consumer, clientId, clientSecret);
    console.log(
      `Wrote consumer credentials to ${spec.consumer.clientIdEnvPath} and ${spec.consumer.clientSecretPath}`,
    );
  }
}

async function convergePublicApp(
  client: ZitadelClient,
  projectId: string,
  appName: string,
  spec: PublicAppSpec,
): Promise<void> {
  const apps = await client.searchApps(projectId, appName);

  let clientId: string;

  if (apps.length > 0) {
    const app = apps[0];
    clientId = app.oidcConfig!.clientId;
    console.log(`Public OIDC app exists: ${appName} (client_id: ${clientId})`);

    try {
      await client.updateOIDCAppConfig(projectId, app.id, {
        redirectUris: spec.redirectUris,
        postLogoutRedirectUris: spec.postLogoutRedirectUris,
        responseTypes: ["OIDC_RESPONSE_TYPE_CODE"],
        grantTypes: zitadelGrantTypes(spec.grantTypes),
        appType: "OIDC_APP_TYPE_USER_AGENT",
        authMethodType: "OIDC_AUTH_METHOD_TYPE_NONE",
        accessTokenRoleAssertion: true,
        idTokenRoleAssertion: true,
        accessTokenType: zitadelAccessTokenType(spec.accessTokenType),
      });
      console.log(`Updated config on: ${appName}`);
    } catch (e) {
      if (e instanceof Error && e.message.includes("already up to date")) {
        console.log(`Config already up to date: ${appName}`);
      } else {
        throw e;
      }
    }
  } else {
    console.log(`Creating public OIDC app: ${appName}`);
    const creds = await client.createOIDCApp(projectId, {
      name: appName,
      redirectUris: spec.redirectUris,
      postLogoutRedirectUris: spec.postLogoutRedirectUris,
      responseTypes: ["OIDC_RESPONSE_TYPE_CODE"],
      grantTypes: zitadelGrantTypes(spec.grantTypes),
      appType: "OIDC_APP_TYPE_USER_AGENT",
      authMethodType: "OIDC_AUTH_METHOD_TYPE_NONE",
      accessTokenRoleAssertion: true,
      idTokenRoleAssertion: true,
      accessTokenType: zitadelAccessTokenType(spec.accessTokenType),
    });
    clientId = creds.clientId;
    console.log(`Created public OIDC app: ${appName} (client_id: ${clientId})`);
  }

  await Deno.writeTextFile(spec.outputPath, clientId);
  console.log(`Wrote OIDC client ID to ${spec.outputPath}`);
}

// Zitadel reads the metadata from the URL again on every update, so an
// unchanged URL still picks up a changed service provider certificate.
export type SamlAppClient = ProjectClient &
  Pick<ZitadelClient, "searchApps" | "createSAMLApp" | "updateSAMLAppConfig">;

export async function convergeSamlApp(
  client: SamlAppClient,
  projectId: string,
  appName: string,
  spec: SamlAppSpec,
): Promise<void> {
  const apps = await client.searchApps(projectId, appName);

  if (apps.length > 0) {
    console.log(`Updating SAML app: ${appName}`);
    await client.updateSAMLAppConfig(projectId, apps[0].id, { metadataUrl: spec.metadataUrl });
    return;
  }

  console.log(`Creating SAML app: ${appName}`);
  await client.createSAMLApp(projectId, { name: appName, metadataUrl: spec.metadataUrl });
}

// A service provider that is down does not delay the apps of the others.
export async function convergeSamlApps(
  client: SamlAppClient,
  spec: Pick<DesiredState, "projects">,
): Promise<void> {
  const failed: string[] = [];

  for (const [projectName, projectSpec] of Object.entries(spec.projects)) {
    const apps = Object.entries(projectSpec.samlApps);
    if (apps.length === 0) continue;

    const projectId = await convergeProject(client, projectName);
    for (const [appName, appSpec] of apps) {
      try {
        await convergeSamlApp(client, projectId, appName, appSpec);
      } catch (e) {
        console.error(`SAML app ${appName} in ${projectName} failed: ${e instanceof Error ? e.message : e}`);
        failed.push(`${appName} in ${projectName}`);
      }
    }
  }

  if (failed.length > 0) {
    throw new Error(`SAML apps not converged: ${failed.join(", ")}`);
  }
}

async function convergeProjectRole(
  client: ZitadelClient,
  projectId: string,
  roleKey: string,
  displayName: string,
): Promise<void> {
  const roles = await client.searchProjectRoles(projectId);
  if (roles.some((r) => r.key === roleKey)) {
    console.log(`Project role already exists: ${roleKey}`);
    return;
  }

  console.log(`Creating project role: ${roleKey}`);
  await client.addProjectRole(projectId, roleKey, displayName);
}

// Created once and then left alone: a password reset or a renamed display
// name is the operator's to make, and re-imposing either on every deploy
// would undo it.
async function convergeUsers(
  client: ZitadelClient,
  users: DesiredState["users"],
  adminOrg: string,
): Promise<void> {
  if (!users || users.length === 0) return;

  const existing = await client.searchUsers();

  for (const user of users) {
    // The login name carries the org domain, and it is also the mailbox
    // address, so the account is addressed the same way everywhere. It is
    // the username itself, not just the email: Stalwart's OIDC directory
    // keys principals by `preferred_username`, so a bare one would name the
    // principal `void` while everything else addresses `void@domain` — two
    // principals, and the catch-all mail in the one nobody opens.
    const loginName = `${user.username}@${adminOrg}`;

    const current = existing.find(
      (u) => u.userName === user.username || u.userName === loginName,
    );

    if (current) {
      // Heals accounts created before the above was true. Only ever applied
      // to accounts this deployment declares — a person's login name is
      // theirs, but this sink account only works when it matches.
      if (current.userName !== loginName) {
        console.log(`Renaming ${current.userName} to ${loginName}`);
        await client.updateUserName(current.id, loginName);
      } else {
        console.log(`User already exists: ${loginName}`);
      }
      continue;
    }

    const password = (await Deno.readTextFile(user.passwordPath)).trim();
    console.log(`Creating user: ${loginName}`);
    await client.createHumanUser(loginName, user.displayName, loginName, password);
  }
}

async function convergeUserGrant(
  client: ZitadelClient,
  projectId: string,
  userName: string,
  roleKeys: string[],
): Promise<void> {
  const users = await client.searchUsers();
  // Both spellings: an account's username may or may not carry the org
  // domain depending on when and how it was created, and matching only the
  // bare form silently granted nothing — leaving the admin without the role
  // the self-service page gates its admin section on.
  const user = users.find(
    (u) => u.userName === userName || u.userName.split("@")[0] === userName,
  );
  if (!user) {
    // Loud, because everything downstream of the grant then fails in ways
    // that look like something else entirely.
    console.error(
      `WARNING: no user matching "${userName}" — roles ${roleKeys.join(", ")} were NOT granted`,
    );
    return;
  }

  const grants = await client.searchUserGrants(user.id, projectId);
  if (grants.length > 0) {
    const grant = grants[0];
    const missing = roleKeys.filter((k) => !grant.roleKeys.includes(k));
    if (missing.length === 0) {
      console.log(`User "${userName}" already has all roles: ${roleKeys.join(", ")}`);
      return;
    }
    console.log(`Adding roles ${missing.join(", ")} to user "${userName}"`);
    await client.updateUserGrant(user.id, grant.id, [...new Set([...grant.roleKeys, ...roleKeys])]);
    return;
  }

  console.log(`Granting roles ${roleKeys.join(", ")} to user "${userName}"`);
  await client.createUserGrant(user.id, projectId, roleKeys);
}

const FLOW_TYPE_IDS: Record<string, string> = {
  externalAuthentication: "1",
  complementToken: "2",
  internalAuthentication: "3",
  complementSAMLResponse: "4",
};

const TRIGGER_TYPE_IDS: Record<string, string> = {
  postAuthentication: "1",
  preCreation: "2",
  postCreation: "3",
  preUserinfoCreation: "4",
  preAccessTokenCreation: "5",
  preSAMLResponseCreation: "6",
};

async function convergeActions(
  client: ZitadelClient,
  actions: Record<string, ActionSpec>,
): Promise<void> {
  if (Object.keys(actions).length === 0) return;

  const existing = await client.listActions();
  const actionIdByName: Record<string, string> = {};

  for (const [name, spec] of Object.entries(actions)) {
    const found = existing.find((a) => a.name === name);

    if (found) {
      if (found.script !== spec.script || found.timeout !== spec.timeout || found.allowedToFail !== spec.allowedToFail) {
        console.log(`Updating action: ${name}`);
        await client.updateAction(found.id, {
          name,
          script: spec.script,
          timeout: spec.timeout,
          allowedToFail: spec.allowedToFail,
        });
      } else {
        console.log(`Action already converged: ${name}`);
      }
      actionIdByName[name] = found.id;
    } else {
      console.log(`Creating action: ${name}`);
      const id = await client.createAction({
        name,
        script: spec.script,
        timeout: spec.timeout,
        allowedToFail: spec.allowedToFail,
      });
      actionIdByName[name] = id;
      console.log(`Created action: ${name} (${id})`);
    }
  }

  // Group triggers by flow+trigger combination
  const triggerMap: Record<string, string[]> = {};
  for (const [name, spec] of Object.entries(actions)) {
    for (const trigger of spec.triggers) {
      const flowId = FLOW_TYPE_IDS[trigger.flowType];
      const triggerId = TRIGGER_TYPE_IDS[trigger.triggerType];
      const key = `${flowId}:${triggerId}`;
      if (!triggerMap[key]) triggerMap[key] = [];
      triggerMap[key].push(actionIdByName[name]);
    }
  }

  // Wire actions to their flow triggers
  for (const [key, actionIds] of Object.entries(triggerMap)) {
    const [flowId, triggerId] = key.split(":");
    const flow = await client.getFlow(flowId);
    const existingTrigger = flow.triggerActions.find((t) => t.triggerType.id === triggerId);
    const existingIds = existingTrigger?.actions.map((a) => a.id) ?? [];

    const needsUpdate = actionIds.length !== existingIds.length ||
      actionIds.some((id, i) => existingIds[i] !== id);

    if (needsUpdate) {
      console.log(`Setting trigger actions: flow=${flowId} trigger=${triggerId} → [${actionIds.join(", ")}]`);
      await client.setTriggerActions(flowId, triggerId, actionIds);
    } else {
      console.log(`Trigger already wired: flow=${flowId} trigger=${triggerId}`);
    }
  }
}

async function convergeInstancePasswordComplexity(
  client: ZitadelClient,
  desired: PasswordComplexityPolicy,
): Promise<void> {
  console.log("Updating instance password complexity policy");
  await client.updatePasswordComplexityPolicy(desired);
}

async function uploadBrandingAssets(
  client: ZitadelClient,
  prefix: string,
  desired: LabelPolicy,
  orgId?: string,
): Promise<void> {
  const assets: [string | null, string][] = [
    [desired.logoUrl, `${prefix}/policy/label/logo`],
    [desired.logoUrlDark, `${prefix}/policy/label/logo/dark`],
    [desired.iconUrl, `${prefix}/policy/label/icon`],
    [desired.iconUrlDark, `${prefix}/policy/label/icon/dark`],
    [desired.fontUrl, `${prefix}/policy/label/font`],
  ];
  for (const [filePath, uploadPath] of assets) {
    if (filePath) {
      console.log(`Uploading asset: ${uploadPath} ← ${filePath}`);
      await client.uploadAsset(uploadPath, filePath, orgId);
    }
  }
}

async function convergeInstanceBranding(
  client: ZitadelClient,
  desired: LabelPolicy,
): Promise<void> {
  console.log("Updating instance branding");
  await client.updateLabelPolicy(desired);
  await uploadBrandingAssets(client, "/assets/v1/instance", desired);
  await client.activateLabelPolicy();
  console.log("Instance branding activated");
}

async function convergeInstanceLanguages(
  client: ZitadelClient,
  languages: { default: string | null; allowed: string[] | null },
): Promise<void> {
  if (languages.default) {
    console.log(`Setting default language: ${languages.default}`);
    await client.setDefaultLanguage(languages.default);
  }
  if (languages.allowed) {
    console.log(`Setting allowed languages: ${languages.allowed.join(", ")}`);
    await client.setRestrictions({ allowedLanguages: { list: languages.allowed } });
  }
}

async function convergeInstanceOIDCSettings(
  client: ZitadelClient,
  settings: NonNullable<InstanceSettings["oidcSettings"]>,
): Promise<void> {
  console.log("Updating OIDC settings");
  await client.updateOIDCSettings({
    accessTokenLifetime: `${settings.accessTokenLifetimeSeconds}s`,
    idTokenLifetime: `${settings.idTokenLifetimeSeconds}s`,
    refreshTokenExpiration: `${settings.refreshTokenExpirationSeconds}s`,
    refreshTokenIdleExpiration: `${settings.refreshTokenIdleExpirationSeconds}s`,
  });
}

const SECRET_GENERATOR_TYPES: Record<string, string> = {
  initializationMail: "1",
  emailVerification: "2",
  phoneVerification: "3",
  passwordReset: "4",
  passwordlessInitialization: "5",
  appSecret: "6",
  otpSms: "7",
  otpEmail: "8",
};

async function convergeInstanceSecretGenerators(
  client: ZitadelClient,
  generators: Record<string, SecretGeneratorConfig>,
): Promise<void> {
  for (const [name, config] of Object.entries(generators)) {
    const typeId = SECRET_GENERATOR_TYPES[name];
    if (!typeId) {
      console.log(`Unknown secret generator type: ${name}, skipping`);
      continue;
    }
    console.log(`Updating secret generator: ${name}`);
    await client.updateSecretGenerator(typeId, config);
  }
}

export async function convergeOrgPasswordComplexity(
  client: ZitadelClient,
  orgId: string,
  desired: PasswordComplexityPolicy,
): Promise<void> {
  const { policy } = await client.getOrgPasswordComplexityPolicy(orgId);
  if (policy.isDefault) {
    console.log("Adding custom org password complexity policy");
    await client.addCustomPasswordComplexityPolicy(desired, orgId);
  } else {
    console.log("Updating custom org password complexity policy");
    await client.updateCustomPasswordComplexityPolicy(desired, orgId);
  }
}

export async function convergeOrgBranding(
  client: ZitadelClient,
  orgId: string,
  desired: LabelPolicy,
): Promise<void> {
  const { policy } = await client.getOrgLabelPolicy(orgId);
  if (policy.isDefault) {
    console.log("Adding custom org branding");
    await client.addCustomLabelPolicy(desired, orgId);
  } else {
    console.log("Updating custom org branding");
    await client.updateCustomLabelPolicy(desired, orgId);
  }
  await uploadBrandingAssets(client, "/assets/v1/org", desired, orgId);
  await client.activateCustomLabelPolicy(orgId);
  console.log("Org branding activated");
}

// The first sign-in creates the account from the provider's claims and each
// later sign-in refreshes them. Linking stays off: it would let a provider
// account take over an existing user whose email address matches.
const IDENTITY_PROVIDER_OPTIONS: IdentityProviderOptions = {
  isLinkingAllowed: false,
  isCreationAllowed: true,
  isAutoCreation: true,
  isAutoUpdate: true,
};

type IdentityProviderKindAdapter<K extends IdentityProviderKind> = {
  [E in ZitadelProviderEndpoint]: {
    endpoint: E;
    providerType: ZitadelProviderType;
    readRequestFields(spec: IdentityProviderSpecOfKind<K>): Promise<IdentityProviderRequestFieldsByEndpoint[E]>;
  };
}[ZitadelProviderEndpoint];

async function readIdentityProviderCredential(providerName: string, path: string): Promise<string> {
  const value = await Deno.readTextFile(path);
  if (value === "") {
    throw new Error(`The credential file ${path} of identity provider ${providerName} is empty`);
  }
  return value;
}

async function readClientSecretCredentials(
  spec: { name: string; clientIdPath: string } & ClientSecretPath,
): Promise<ClientSecretCredentials> {
  return {
    clientId: await readIdentityProviderCredential(spec.name, spec.clientIdPath),
    clientSecret: await readIdentityProviderCredential(spec.name, spec.clientSecretPath),
  };
}

// Zitadel takes the private key as a proto3 `bytes` field, which proto3 JSON
// carries as base64: https://protobuf.dev/programming-guides/json/
// (checked 2026-12-07).
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

async function readPrivateKeyCredentials(
  spec: IdentityProviderSpecOfKind<IdentityProviderKind.Apple>,
): Promise<PrivateKeyCredentials> {
  const privateKey = await readIdentityProviderCredential(spec.name, spec.privateKeyPath);
  if (!BASE64_PATTERN.test(privateKey)) {
    throw new Error(`The credential file ${spec.privateKeyPath} of identity provider ${spec.name} is not base64`);
  }
  return {
    clientId: await readIdentityProviderCredential(spec.name, spec.clientIdPath),
    privateKey,
  };
}

const IDENTITY_PROVIDER_KIND_ADAPTERS: { [K in IdentityProviderKind]: IdentityProviderKindAdapter<K> } = {
  [IdentityProviderKind.Oidc]: {
    endpoint: ZitadelProviderEndpoint.GenericOidc,
    providerType: ZitadelProviderType.GenericOidc,
    readRequestFields: async (spec) => ({
      ...(await readClientSecretCredentials(spec)),
      issuer: spec.issuer,
      isIdTokenMapping: false,
      usePkce: true,
    }),
  },
  [IdentityProviderKind.OAuth]: {
    endpoint: ZitadelProviderEndpoint.OAuth,
    providerType: ZitadelProviderType.OAuth,
    readRequestFields: async (spec) => ({
      ...(await readClientSecretCredentials(spec)),
      authorizationEndpoint: spec.authorizationEndpoint,
      tokenEndpoint: spec.tokenEndpoint,
      userEndpoint: spec.userEndpoint,
      idAttribute: spec.idAttribute,
      usePkce: spec.usePkce,
    }),
  },
  [IdentityProviderKind.Google]: {
    endpoint: ZitadelProviderEndpoint.Google,
    providerType: ZitadelProviderType.Google,
    readRequestFields: readClientSecretCredentials,
  },
  [IdentityProviderKind.GitLab]: {
    endpoint: ZitadelProviderEndpoint.GitLab,
    providerType: ZitadelProviderType.GitLab,
    readRequestFields: readClientSecretCredentials,
  },
  [IdentityProviderKind.GitLabSelfHosted]: {
    endpoint: ZitadelProviderEndpoint.GitLabSelfHosted,
    providerType: ZitadelProviderType.GitLabSelfHosted,
    readRequestFields: async (spec) => ({
      ...(await readClientSecretCredentials(spec)),
      issuer: spec.issuer,
    }),
  },
  [IdentityProviderKind.GitHub]: {
    endpoint: ZitadelProviderEndpoint.GitHub,
    providerType: ZitadelProviderType.GitHub,
    readRequestFields: readClientSecretCredentials,
  },
  [IdentityProviderKind.GitHubEnterprise]: {
    endpoint: ZitadelProviderEndpoint.GitHubEnterprise,
    providerType: ZitadelProviderType.GitHubEnterprise,
    readRequestFields: async (spec) => ({
      ...(await readClientSecretCredentials(spec)),
      authorizationEndpoint: spec.authorizationEndpoint,
      tokenEndpoint: spec.tokenEndpoint,
      userEndpoint: spec.userEndpoint,
    }),
  },
  [IdentityProviderKind.EntraId]: {
    endpoint: ZitadelProviderEndpoint.AzureAd,
    providerType: ZitadelProviderType.AzureAd,
    readRequestFields: async (spec) => ({
      ...(await readClientSecretCredentials(spec)),
      tenant: { tenantId: spec.tenantId },
      emailVerified: true,
    }),
  },
  [IdentityProviderKind.Apple]: {
    endpoint: ZitadelProviderEndpoint.Apple,
    providerType: ZitadelProviderType.Apple,
    readRequestFields: async (spec) => ({
      ...(await readPrivateKeyCredentials(spec)),
      teamId: spec.teamId,
      keyId: spec.keyId,
    }),
  },
};

async function convergeOrgIdentityProvider<K extends IdentityProviderKind>(
  client: ZitadelClient,
  orgId: string,
  spec: IdentityProviderSpecOfKind<K>,
  existingProviders: readonly OrgIdentityProvider[],
): Promise<string> {
  const adapter: IdentityProviderKindAdapter<K> = IDENTITY_PROVIDER_KIND_ADAPTERS[spec.kind];
  const matching = existingProviders.filter((provider) => provider.name === spec.name);
  const [existing, ...duplicates] = matching;
  if (duplicates.length > 0) {
    throw new Error(`Org ${orgId} has ${matching.length} identity providers named ${spec.name}`);
  }
  if (existing !== undefined && existing.type !== adapter.providerType) {
    throw new Error(
      `Identity provider ${spec.name} in org ${orgId} has type ${existing.type}, not ${adapter.providerType}; ` +
        "refusing to overwrite it",
    );
  }

  const request: IdentityProviderRequest = {
    name: spec.name,
    scopes: spec.scopes,
    providerOptions: IDENTITY_PROVIDER_OPTIONS,
    ...(await adapter.readRequestFields(spec)),
  };

  if (existing === undefined) {
    console.log(`Creating identity provider ${spec.name} in org ${orgId}`);
    const id = await client.addOrgIdentityProvider(orgId, adapter.endpoint, request);
    console.log(`Created identity provider ${spec.name} (${id})`);
    return id;
  }

  console.log(`Updating identity provider ${spec.name} (${existing.id}) in org ${orgId}`);
  await client.updateOrgIdentityProvider(orgId, adapter.endpoint, existing.id, request);
  return existing.id;
}

export async function convergeOrgIdentityProviders(
  client: ZitadelClient,
  orgId: string,
  specs: readonly IdentityProviderSpec[],
): Promise<string[]> {
  if (specs.length === 0) return [];

  const existingProviders = await client.listOrgIdentityProviders(orgId);
  const ids: string[] = [];
  for (const spec of specs) {
    ids.push(await convergeOrgIdentityProvider(client, orgId, spec, existingProviders));
  }
  return ids;
}

export async function convergeOrgLoginPolicy(
  client: ZitadelClient,
  orgId: string,
  desired: OrgLoginPolicySpec,
  desiredIdpIds: readonly string[],
): Promise<void> {
  const current = await client.getOrgLoginPolicy(orgId);

  if (current.isDefault) {
    // Copied from the inherited policy: a custom policy that forces MFA
    // without any factor is rejected by Zitadel.
    const secondFactors = await client.listOrgLoginPolicySecondFactors(orgId);
    const multiFactors = await client.listOrgLoginPolicyMultiFactors(orgId);
    console.log(`Adding custom login policy to org ${orgId}: ${JSON.stringify(desired)}`);
    await client.addCustomOrgLoginPolicy(orgId, {
      ...buildDeclaredLoginPolicyUpdate(current.policy, desired),
      secondFactors,
      multiFactors,
      idps: desiredIdpIds.map((idpId) => ({ idpId, ownerType: IdpOwnerType.Org })),
    });
    return;
  }

  // Linked before the policy update so that turning off password login
  // never leaves the org without a way to sign in.
  const linkedIdpIds = new Set((await client.listOrgLoginPolicyIdps(orgId)).map((link) => link.idpId));
  for (const idpId of desiredIdpIds) {
    if (linkedIdpIds.has(idpId)) continue;
    console.log(`Linking identity provider ${idpId} to the login policy of org ${orgId}`);
    await client.addIdpToOrgLoginPolicy(orgId, idpId);
  }

  const update = buildDeclaredLoginPolicyUpdate(current.policy, desired);
  if (isDeepStrictEqual(update, buildLoginPolicyUpdate(current.policy, {}))) {
    console.log(`Login policy of org ${orgId} already converged`);
  } else {
    console.log(`Updating login policy of org ${orgId}: ${JSON.stringify(desired)}`);
    await client.updateCustomOrgLoginPolicy(orgId, update);
  }

  const desiredIdpIdSet = new Set(desiredIdpIds);
  const undesiredIdpIds = [...linkedIdpIds].filter((idpId) => !desiredIdpIdSet.has(idpId));
  if (undesiredIdpIds.length === 0) return;

  // Links to instance providers are not declared per org and stay.
  const orgProviderIds = new Set((await client.listOrgIdentityProviders(orgId)).map((provider) => provider.id));
  for (const idpId of undesiredIdpIds.filter((id) => orgProviderIds.has(id))) {
    console.log(`Unlinking identity provider ${idpId} from the login policy of org ${orgId}`);
    await client.removeIdpFromOrgLoginPolicy(orgId, idpId);
  }
}

async function convergePrivacyPolicy(
  client: ZitadelClient,
  link: string | null,
): Promise<void> {
  if (!link) {
    console.log("No privacy policy link configured, skipping");
    return;
  }

  const current = await client.getPrivacyPolicy();
  if (current.privacyLink === link) {
    console.log("Privacy policy link already converged");
    return;
  }

  console.log(`Setting privacy policy link: ${link}`);
  await client.updatePrivacyPolicy({
    ...current,
    privacyLink: link,
  });
}

async function configure(client: ZitadelClient, spec: DesiredState): Promise<void> {
  await convergeDomainPolicy(client, spec.policies.domainPolicy);
  await convergeLoginPolicy(client, spec.policies.loginPolicy);
  await convergeSecurityPolicy(client, spec.policies.enableImpersonation);
  await convergeTokenExchangeFeature(client, spec.policies.enableImpersonation);
  await convergeAdminIamRoles(client, spec.adminUsername, spec.adminIamRoles);
  await convergeUsers(client, spec.users, spec.adminOrg);

  await convergeOrgDomain(client, spec.adminOrg);
  await convergeUserEmails(client, spec.adminOrg);
  await convergePrivacyPolicy(client, spec.privacyPolicyLink);

  const orgMap = await convergeOrgs(client, spec.orgDomains);

  if (spec.policies.disallowPublicOrgRegistration) {
    console.log("Disabling public organization registration");
    await client.setRestrictions({ disallowPublicOrgRegistration: true });
  }

  // Instance-level settings
  if (spec.instance) {
    if (spec.instance.passwordComplexity) {
      await convergeInstancePasswordComplexity(client, spec.instance.passwordComplexity);
    }
    if (spec.instance.branding) {
      await convergeInstanceBranding(client, spec.instance.branding);
    }
    if (spec.instance.languages) {
      await convergeInstanceLanguages(client, spec.instance.languages);
    }
    if (spec.instance.oidcSettings) {
      await convergeInstanceOIDCSettings(client, spec.instance.oidcSettings);
    }
    if (spec.instance.secretGenerators) {
      await convergeInstanceSecretGenerators(client, spec.instance.secretGenerators);
    }
  }

  // Org-level settings
  if (spec.orgs) {
    for (const [orgName, orgSettings] of Object.entries(spec.orgs)) {
      const orgId = orgMap.get(orgName);
      if (!orgId) throw new Error(`Org settings for ${orgName} match no organization in orgDomains`);
      if (orgSettings.passwordComplexity) {
        await convergeOrgPasswordComplexity(client, orgId, orgSettings.passwordComplexity);
      }
      if (orgSettings.branding) {
        await convergeOrgBranding(client, orgId, orgSettings.branding);
      }
      const identityProviderIds = await convergeOrgIdentityProviders(client, orgId, orgSettings.identityProviders);
      if (orgSettings.loginPolicy !== null) {
        await convergeOrgLoginPolicy(client, orgId, orgSettings.loginPolicy, identityProviderIds);
      }
    }
  }

  const allOrgIds = spec.orgDomains.map((d) => orgMap.get(d)!).filter(Boolean);
  const adminOrgId = orgMap.get(spec.adminOrg)!;
  const grantedOrgIds = allOrgIds.filter((id) => id !== adminOrgId);

  for (const [projectName, projectSpec] of Object.entries(spec.projects)) {
    const projectId = await convergeProject(client, projectName);

    for (const [appName, appSpec] of Object.entries(projectSpec.apps)) {
      if (appSpec.type === "confidential") {
        await convergeConfidentialApp(client, projectId, appName, appSpec as ConfidentialAppSpec);
      } else {
        await convergePublicApp(client, projectId, appName, appSpec as PublicAppSpec);
      }
    }

    for (const [roleKey, roleSpec] of Object.entries(projectSpec.roles)) {
      await convergeProjectRole(client, projectId, roleKey, roleSpec.displayName);
    }

    for (const [userName, roleKeys] of Object.entries(projectSpec.userGrants)) {
      await convergeUserGrant(client, projectId, userName, roleKeys);
    }

    if (grantedOrgIds.length > 0) {
      const roleKeys = Object.keys(projectSpec.roles);
      await convergeProjectGrants(client, projectId, grantedOrgIds, roleKeys);
    }
  }

  await convergeActions(client, spec.actions);

  console.log("Configuration complete");
}

enum Task {
  Configure = "configure",
  SamlApps = "saml-apps",
}

const TASKS: Record<Task, (client: ZitadelClient, spec: DesiredState) => Promise<void>> = {
  [Task.Configure]: configure,
  [Task.SamlApps]: convergeSamlApps,
};

async function main(): Promise<void> {
  const [taskName, specPath] = Deno.args;
  const task = Object.values(Task).find((t) => t === taskName);
  if (!task || !specPath) {
    console.error(`Usage: zitadel-configure.ts <${Object.values(Task).join("|")}> <desired-state.json>`);
    Deno.exit(1);
  }

  const spec: DesiredState = JSON.parse(await Deno.readTextFile(specPath));
  const token = (await Deno.readTextFile(spec.patPath)).trim();
  const client = new ZitadelClient(spec.apiUrl, token);

  await waitForApi(client);
  await TASKS[task](client, spec);
}

if (import.meta.main) await main();
