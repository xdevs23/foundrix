import { deepStrictEqual, rejects, throws } from "node:assert/strict";
import {
  type AppConsumerSpec,
  convergeLoginPolicy,
  convergeOrgBranding,
  convergeOrgIdentityProviders,
  convergeOrgLoginPolicy,
  convergeOrgPasswordComplexity,
  convergeSamlApps,
  type DesiredState,
  IdentityProviderKind,
  type IdentityProviderSpec,
  type OrgLoginPolicySpec,
  type ProjectSpec,
  resolvePasswdUser,
  type SamlAppClient,
  writeAppConsumerCredentials,
  ZitadelClient,
} from "./zitadel-configure.ts";

type Call = [method: string, ...args: unknown[]];

class FakeClient implements SamlAppClient {
  readonly calls: Call[] = [];

  constructor(
    private readonly existingApps: Record<string, string>,
    private readonly failingApps: Set<string> = new Set(),
  ) {}

  searchProjects(name: string) {
    return Promise.resolve([{ id: `project-${name}`, name }]);
  }

  getProject(id: string) {
    return Promise.resolve({ name: id, projectRoleAssertion: true });
  }

  updateProject(id: string) {
    this.calls.push(["updateProject", id]);
    return Promise.resolve();
  }

  createProject(name: string) {
    this.calls.push(["createProject", name]);
    return Promise.resolve(`project-${name}`);
  }

  searchApps(_projectId: string, name: string) {
    if (this.failingApps.has(name)) return Promise.reject(new Error(`${name} is down`));
    const id = this.existingApps[name];
    return Promise.resolve(id === undefined ? [] : [{ id, name }]);
  }

  createSAMLApp(projectId: string, app: { name: string; metadataUrl: string }) {
    this.calls.push(["createSAMLApp", projectId, app]);
    return Promise.resolve();
  }

  updateSAMLAppConfig(projectId: string, appId: string, config: { metadataUrl: string }) {
    this.calls.push(["updateSAMLAppConfig", projectId, appId, config]);
    return Promise.resolve();
  }
}

function project(samlApps: string[]): ProjectSpec {
  return {
    apps: {},
    samlApps: Object.fromEntries(samlApps.map((name) => [name, { metadataUrl: `https://${name}/metadata` }])),
    roles: {},
    userGrants: {},
  };
}

function spec(projects: Record<string, string[]>): Pick<DesiredState, "projects"> {
  return { projects: Object.fromEntries(Object.entries(projects).map(([name, apps]) => [name, project(apps)])) };
}

Deno.test("updates a registered SAML app and creates a missing one", async () => {
  const client = new FakeClient({ cms: "app-1" });
  await convergeSamlApps(client, spec({ site: ["cms", "app"] }));
  deepStrictEqual(client.calls, [
    ["updateSAMLAppConfig", "project-site", "app-1", { metadataUrl: "https://cms/metadata" }],
    ["createSAMLApp", "project-site", { name: "app", metadataUrl: "https://app/metadata" }],
  ]);
});

Deno.test("skips a project without SAML apps", async () => {
  const client = new FakeClient({});
  await convergeSamlApps(client, spec({ other: [] }));
  deepStrictEqual(client.calls, []);
});

Deno.test("tries every SAML app and names exactly the failed ones", async () => {
  const client = new FakeClient({}, new Set(["cms", "admin"]));
  await rejects(
    convergeSamlApps(client, spec({ site: ["cms", "app"], tools: ["admin"] })),
    { message: "SAML apps not converged: cms in site, admin in tools" },
  );
  deepStrictEqual(client.calls, [
    ["createSAMLApp", "project-site", { name: "app", metadataUrl: "https://app/metadata" }],
  ]);
});

Deno.test("treats an update without changes as converged", async () => {
  const fetch = globalThis.fetch;
  globalThis.fetch = () =>
    Promise.resolve(new Response('{"code":9,"message":"No changes"}', { status: 400 }));
  try {
    const client = new ZitadelClient("http://zitadel", "token");
    await client.updateSAMLAppConfig("project", "app", { metadataUrl: "https://cms/metadata" });
  } finally {
    globalThis.fetch = fetch;
  }
});

type OrgRequest = [method: string, path: string, orgId: string | null];

async function recordOrgRequests(
  orgIdsWithCustomPolicies: Set<string>,
  converge: (client: ZitadelClient) => Promise<void>,
): Promise<OrgRequest[]> {
  const requests: OrgRequest[] = [];
  const { fetch } = globalThis;
  const { readFile } = Deno;
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init);
    const orgId = request.headers.get("x-zitadel-orgid");
    requests.push([request.method, new URL(request.url).pathname, orgId]);
    const isDefault = orgId === null || !orgIdsWithCustomPolicies.has(orgId);
    return Promise.resolve(Response.json(request.method === "GET" ? { policy: { isDefault } } : {}));
  };
  Object.defineProperty(Deno, "readFile", { value: () => Promise.resolve(new Uint8Array([0])) });
  try {
    await converge(new ZitadelClient("http://zitadel", "token"));
  } finally {
    globalThis.fetch = fetch;
    Object.defineProperty(Deno, "readFile", { value: readFile });
  }
  return requests;
}

const passwordComplexity: Parameters<typeof convergeOrgPasswordComplexity>[2] = {
  minLength: 12,
  hasUppercase: true,
  hasLowercase: true,
  hasNumber: true,
  hasSymbol: false,
};

const branding: Parameters<typeof convergeOrgBranding>[2] = {
  primaryColor: "#112233",
  backgroundColor: "#ffffff",
  warnColor: "#ff0000",
  fontColor: "#000000",
  primaryColorDark: "#334455",
  backgroundColorDark: "#000000",
  warnColorDark: "#ff4444",
  fontColorDark: "#ffffff",
  hideLoginNameSuffix: false,
  disableWatermark: true,
  themeMode: 0,
  logoUrl: "/branding/logo.png",
  logoUrlDark: null,
  iconUrl: null,
  iconUrlDark: null,
  fontUrl: null,
};

Deno.test("applies org password complexity in the target org", async () => {
  const requests = await recordOrgRequests(
    new Set(),
    (client) => convergeOrgPasswordComplexity(client, "org-a", passwordComplexity),
  );
  deepStrictEqual(requests, [
    ["GET", "/management/v1/policies/password/complexity", "org-a"],
    ["POST", "/management/v1/policies/password/complexity", "org-a"],
  ]);
});

Deno.test("applies org branding and uploads its assets in the target org", async () => {
  const requests = await recordOrgRequests(
    new Set(["org-a"]),
    (client) => convergeOrgBranding(client, "org-a", branding),
  );
  deepStrictEqual(requests, [
    ["GET", "/management/v1/policies/label", "org-a"],
    ["PUT", "/management/v1/policies/label", "org-a"],
    ["POST", "/assets/v1/org/policy/label/logo", "org-a"],
    ["POST", "/management/v1/policies/label/_activate", "org-a"],
  ]);
});

Deno.test("converges the settings of each org in that org instead of the admin org", async () => {
  const requests = await recordOrgRequests(new Set(["org-b"]), async (client) => {
    for (const orgId of ["org-a", "org-b"]) {
      await convergeOrgPasswordComplexity(client, orgId, passwordComplexity);
      await convergeOrgBranding(client, orgId, branding);
    }
  });
  deepStrictEqual(requests, [
    ["GET", "/management/v1/policies/password/complexity", "org-a"],
    ["POST", "/management/v1/policies/password/complexity", "org-a"],
    ["GET", "/management/v1/policies/label", "org-a"],
    ["POST", "/management/v1/policies/label", "org-a"],
    ["POST", "/assets/v1/org/policy/label/logo", "org-a"],
    ["POST", "/management/v1/policies/label/_activate", "org-a"],
    ["GET", "/management/v1/policies/password/complexity", "org-b"],
    ["PUT", "/management/v1/policies/password/complexity", "org-b"],
    ["GET", "/management/v1/policies/label", "org-b"],
    ["PUT", "/management/v1/policies/label", "org-b"],
    ["POST", "/assets/v1/org/policy/label/logo", "org-b"],
    ["POST", "/management/v1/policies/label/_activate", "org-b"],
  ]);
});

type LoginPolicyRequest = [method: string, path: string, body: unknown];

async function recordLoginPolicyRequests(
  currentPolicy: Record<string, unknown>,
  desired: DesiredState["policies"]["loginPolicy"],
): Promise<LoginPolicyRequest[]> {
  const requests: LoginPolicyRequest[] = [];
  const { fetch } = globalThis;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const body = request.method === "GET" ? undefined : await request.json();
    requests.push([request.method, new URL(request.url).pathname, body]);
    return Response.json(request.method === "GET" ? { policy: currentPolicy } : {});
  };
  try {
    await convergeLoginPolicy(new ZitadelClient("http://zitadel", "token"), desired);
  } finally {
    globalThis.fetch = fetch;
  }
  return requests;
}

const responseOnlyLoginPolicyFields = {
  details: { sequence: "42", resourceOwner: "instance" },
  isDefault: true,
  secondFactors: ["SECOND_FACTOR_TYPE_OTP"],
  multiFactors: ["MULTI_FACTOR_TYPE_U2F_WITH_VERIFICATION"],
  idps: [{ idpId: "idp-1", idpName: "Upstream", idpType: "IDP_TYPE_OIDC" }],
};

const undeclaredLoginPolicyFields = {
  allowUsernamePassword: true,
  passwordlessType: "PASSWORDLESS_TYPE_ALLOWED",
  hidePasswordReset: true,
  defaultRedirectUri: "https://app.example.com",
  passwordCheckLifetime: "864000s",
  externalLoginCheckLifetime: "864000s",
  mfaInitSkipLifetime: "2592000s",
  secondFactorCheckLifetime: "64800s",
  multiFactorCheckLifetime: "43200s",
};

const undeclaredLoginPolicyUpdate = {
  ...undeclaredLoginPolicyFields,
  ignoreUnknownUsernames: false,
  disableLoginWithEmail: false,
  disableLoginWithPhone: false,
};

const defaultLoginPolicy: DesiredState["policies"]["loginPolicy"] = {
  allowRegister: false,
  allowExternalIdp: false,
  forceMfa: false,
  forceMfaLocalOnly: false,
  allowDomainDiscovery: true,
  mfaInitSkipLifetime: null,
};

const currentLoginPolicy = {
  ...responseOnlyLoginPolicyFields,
  ...undeclaredLoginPolicyFields,
  allowDomainDiscovery: true,
};

Deno.test("leaves a converged login policy untouched when proto3 omits its false booleans", async () => {
  const requests = await recordLoginPolicyRequests(currentLoginPolicy, defaultLoginPolicy);
  deepStrictEqual(requests, [["GET", "/admin/v1/policies/login", undefined]]);
});

Deno.test("leaves a converged login policy untouched when every boolean is present", async () => {
  const requests = await recordLoginPolicyRequests(
    { ...currentLoginPolicy, allowRegister: false, allowExternalIdp: false, forceMfa: true, forceMfaLocalOnly: false },
    { ...defaultLoginPolicy, forceMfa: true },
  );
  deepStrictEqual(requests, [["GET", "/admin/v1/policies/login", undefined]]);
});

for (
  const [change, desired] of [
    ["forces MFA on every login", { ...defaultLoginPolicy, forceMfa: true }],
    ["forces MFA on local logins only", { ...defaultLoginPolicy, forceMfaLocalOnly: true }],
    ["disables domain discovery", { ...defaultLoginPolicy, allowDomainDiscovery: false }],
  ] as const
) {
  Deno.test(`${change} in one update that keeps the undeclared fields`, async () => {
    const requests = await recordLoginPolicyRequests(currentLoginPolicy, desired);
    deepStrictEqual(requests, [
      ["GET", "/admin/v1/policies/login", undefined],
      ["PUT", "/admin/v1/policies/login", {
        ...undeclaredLoginPolicyUpdate,
        ...desired,
        mfaInitSkipLifetime: undeclaredLoginPolicyFields.mfaInitSkipLifetime,
      }],
    ]);
  });
}

Deno.test("enables domain discovery that proto3 omits as false", async () => {
  const { allowDomainDiscovery: _, ...withoutDomainDiscovery } = currentLoginPolicy;
  const requests = await recordLoginPolicyRequests(withoutDomainDiscovery, defaultLoginPolicy);
  deepStrictEqual(requests, [
    ["GET", "/admin/v1/policies/login", undefined],
    ["PUT", "/admin/v1/policies/login", {
      ...undeclaredLoginPolicyUpdate,
      ...defaultLoginPolicy,
      mfaInitSkipLifetime: undeclaredLoginPolicyFields.mfaInitSkipLifetime,
    }],
  ]);
});

Deno.test("turns off the optional MFA setup prompt in one update", async () => {
  const requests = await recordLoginPolicyRequests(currentLoginPolicy, {
    ...defaultLoginPolicy,
    mfaInitSkipLifetime: "0s",
  });
  deepStrictEqual(requests, [
    ["GET", "/admin/v1/policies/login", undefined],
    ["PUT", "/admin/v1/policies/login", { ...undeclaredLoginPolicyUpdate, ...defaultLoginPolicy, mfaInitSkipLifetime: "0s" }],
  ]);
});

{
  const { mfaInitSkipLifetime: _, ...withoutMfaInitSkipLifetime } = currentLoginPolicy;

  Deno.test("leaves a zero MFA setup skip lifetime omitted by proto3 untouched when none is declared", async () => {
    const requests = await recordLoginPolicyRequests(withoutMfaInitSkipLifetime, defaultLoginPolicy);
    deepStrictEqual(requests, [["GET", "/admin/v1/policies/login", undefined]]);
  });

  for (
    const [form, current] of [
      ["omitted by proto3", withoutMfaInitSkipLifetime],
      ["sent as 0s", { ...currentLoginPolicy, mfaInitSkipLifetime: "0s" }],
      ["sent with fractional seconds", { ...currentLoginPolicy, mfaInitSkipLifetime: "0.000s" }],
    ] as const
  ) {
    Deno.test(`leaves a zero MFA setup skip lifetime ${form} untouched`, async () => {
      const requests = await recordLoginPolicyRequests(current, { ...defaultLoginPolicy, mfaInitSkipLifetime: "0s" });
      deepStrictEqual(requests, [["GET", "/admin/v1/policies/login", undefined]]);
    });
  }

  for (
    const [form, current] of [
      ["omitted by proto3", withoutMfaInitSkipLifetime],
      ["sent as 0s", { ...currentLoginPolicy, mfaInitSkipLifetime: "0s" }],
    ] as const
  ) {
    Deno.test(`restores the MFA setup skip lifetime over a zero one ${form}`, async () => {
      const desired = { ...defaultLoginPolicy, mfaInitSkipLifetime: "2592000s" } as const;
      const requests = await recordLoginPolicyRequests(current, desired);
      deepStrictEqual(requests, [
        ["GET", "/admin/v1/policies/login", undefined],
        ["PUT", "/admin/v1/policies/login", { ...undeclaredLoginPolicyUpdate, ...desired }],
      ]);
    });
  }
}

const passwd = [
  "root:x:0:0:System administrator:/root:/run/current-system/sw/bin/bash",
  "grafana-agent:x:971:971::/var/empty:/run/current-system/sw/bin/nologin",
  "grafana:x:973:970::/var/lib/grafana:/run/current-system/sw/bin/nologin",
  "",
].join("\n");

Deno.test("resolves the uid and gid of the named account, not of one sharing its prefix", () => {
  deepStrictEqual(resolvePasswdUser(passwd, "grafana"), { uid: 973, gid: 970 });
});

Deno.test("refuses an account missing from passwd", () => {
  throws(() => resolvePasswdUser(passwd, "prometheus"), {
    message: "System account prometheus is not listed in /etc/passwd",
  });
});

Deno.test("refuses an account listed more than once", () => {
  throws(() => resolvePasswdUser(`${passwd}grafana:x:974:974::/:/bin/false\n`, "grafana"), {
    message: "System account grafana is listed 2 times in /etc/passwd",
  });
});

for (
  const [defect, entry] of [
    ["a non-numeric uid", "grafana:x:abc:970::/var/lib/grafana:/bin/false"],
    ["a negative gid", "grafana:x:973:-1::/var/lib/grafana:/bin/false"],
    ["missing fields", "grafana:x:973:970"],
  ] as const
) {
  Deno.test(`refuses a passwd entry with ${defect}`, () => {
    throws(() => resolvePasswdUser(`${entry}\n`, "grafana"), {
      message: "The /etc/passwd entry of system account grafana is malformed",
    });
  });
}

const grafanaConsumer: AppConsumerSpec = {
  clientIdVar: "GF_AUTH_GENERIC_OAUTH_CLIENT_ID",
  user: "grafana",
  clientIdEnvPath: "/run/zitadel-clients/grafana.env",
  clientSecretPath: "/run/zitadel-clients/grafana.secret",
};

async function recordFileSystemCalls(write: () => Promise<void>): Promise<Call[]> {
  const calls: Call[] = [];
  const replacements: Record<string, unknown> = {
    readTextFile: (path: string) =>
      path === "/etc/passwd" ? Promise.resolve(passwd) : Promise.reject(new Deno.errors.NotFound(path)),
    mkdir: (path: string) => {
      calls.push(["mkdir", path]);
      return Promise.resolve();
    },
    open: (path: string, options: Deno.OpenOptions) => {
      calls.push(["open", path, options]);
      return Promise.resolve({
        write: (bytes: Uint8Array) => {
          calls.push(["write", path, new TextDecoder().decode(bytes)]);
          return Promise.resolve(bytes.length);
        },
        sync: () => {
          calls.push(["sync", path]);
          return Promise.resolve();
        },
        close: () => {
          calls.push(["close", path]);
        },
      });
    },
    chown: (path: string, uid: number, gid: number) => {
      calls.push(["chown", path, uid, gid]);
      return Promise.resolve();
    },
    chmod: (path: string, mode: number) => {
      calls.push(["chmod", path, mode]);
      return Promise.resolve();
    },
    rename: (from: string, to: string) => {
      calls.push(["rename", from, to]);
      return Promise.resolve();
    },
  };
  const originals = Object.keys(replacements).map((name) => [name, Object.getOwnPropertyDescriptor(Deno, name)] as const);
  for (const [name, value] of Object.entries(replacements)) {
    Object.defineProperty(Deno, name, { value, configurable: true, writable: true });
  }
  try {
    await write();
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor !== undefined) Object.defineProperty(Deno, name, descriptor);
    }
  }
  return calls;
}

function credentialFileWrite(path: string, contents: string): Call[] {
  const tmp = `${path}.tmp.${Deno.pid}`;
  return [
    ["mkdir", "/run/zitadel-clients"],
    ["open", tmp, { write: true, createNew: true, mode: 0o600 }],
    ["write", tmp, contents],
    ["sync", tmp],
    ["close", tmp],
    ["chmod", tmp, 0o400],
    ["chown", tmp, 973, 970],
    ["rename", tmp, path],
  ];
}

Deno.test("hands the consumer account its raw secret and client ID env file, readable by that account only", async () => {
  const calls = await recordFileSystemCalls(() =>
    writeAppConsumerCredentials(grafanaConsumer, "312345678@monitoring", "s3cr$t with spaces")
  );
  deepStrictEqual(calls, [
    ...credentialFileWrite("/run/zitadel-clients/grafana.secret", "s3cr$t with spaces"),
    ...credentialFileWrite(
      "/run/zitadel-clients/grafana.env",
      "GF_AUTH_GENERIC_OAUTH_CLIENT_ID=312345678@monitoring\n",
    ),
  ]);
});

for (
  const [content, clientId] of [
    ["a newline", "312345678@monitoring\nLD_PRELOAD=/tmp/evil.so"],
    ["a shell expansion", "312345678@$(reboot)"],
  ] as const
) {
  Deno.test(`writes no consumer credential for a client ID containing ${content}`, async () => {
    const calls = await recordFileSystemCalls(() =>
      rejects(writeAppConsumerCredentials(grafanaConsumer, clientId, "secret"), {
        message: `Client ID ${JSON.stringify(clientId)} contains characters that cannot be written to /run/zitadel-clients/grafana.env`,
      })
    );
    deepStrictEqual(calls, []);
  });
}

type ZitadelRequest = [method: string, path: string, orgId: string | null, body: unknown];

async function recordZitadelRequests(
  responses: Record<string, unknown>,
  credentialFiles: Record<string, string>,
  converge: (client: ZitadelClient) => Promise<void>,
): Promise<ZitadelRequest[]> {
  const requests: ZitadelRequest[] = [];
  const { fetch } = globalThis;
  const readTextFile = Object.getOwnPropertyDescriptor(Deno, "readTextFile");
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    const text = await request.text();
    requests.push([request.method, path, request.headers.get("x-zitadel-orgid"), text === "" ? undefined : JSON.parse(text)]);
    return Response.json(responses[`${request.method} ${path}`] ?? {});
  };
  Object.defineProperty(Deno, "readTextFile", {
    value: (path: string) => {
      const contents = credentialFiles[path];
      return contents === undefined ? Promise.reject(new Deno.errors.NotFound(path)) : Promise.resolve(contents);
    },
    configurable: true,
    writable: true,
  });
  try {
    await converge(new ZitadelClient("http://zitadel", "token"));
  } finally {
    globalThis.fetch = fetch;
    if (readTextFile !== undefined) Object.defineProperty(Deno, "readTextFile", readTextFile);
  }
  return requests;
}

const googleProvider = {
  kind: IdentityProviderKind.Oidc,
  name: "Google",
  issuer: "https://accounts.google.com",
  scopes: ["openid", "profile", "email"],
  clientIdPath: "/run/credentials/zitadel-configure.service/idp-example-com-Google-client-id",
  clientSecretPath: "/run/credentials/zitadel-configure.service/idp-example-com-Google-client-secret",
} satisfies IdentityProviderSpec;

const contosoProvider = {
  kind: IdentityProviderKind.EntraId,
  name: "Contoso",
  tenantId: "11111111-1111-1111-1111-111111111111",
  scopes: ["openid", "profile", "email", "User.Read"],
  clientIdPath: "/run/credentials/zitadel-configure.service/idp-example-com-Contoso-client-id",
  clientSecretPath: "/run/credentials/zitadel-configure.service/idp-example-com-Contoso-client-secret",
} satisfies IdentityProviderSpec;

function providerCredentialFiles(googleSecret: string, contosoSecret: string): Record<string, string> {
  return {
    [googleProvider.clientIdPath]: "google-client.apps.googleusercontent.com",
    [googleProvider.clientSecretPath]: googleSecret,
    [contosoProvider.clientIdPath]: "22222222-2222-2222-2222-222222222222",
    [contosoProvider.clientSecretPath]: contosoSecret,
  };
}

const orgProviderSearch = {
  queries: [{ ownerTypeQuery: { ownerType: "IDP_OWNER_TYPE_ORG" } }],
};

const providerOptions = {
  isLinkingAllowed: false,
  isCreationAllowed: true,
  isAutoCreation: true,
  isAutoUpdate: true,
};

function googleProviderBody(clientSecret: string) {
  return {
    name: "Google",
    issuer: "https://accounts.google.com",
    clientId: "google-client.apps.googleusercontent.com",
    clientSecret,
    scopes: ["openid", "profile", "email"],
    providerOptions,
    isIdTokenMapping: false,
    usePkce: true,
  };
}

function contosoProviderBody(clientSecret: string) {
  return {
    name: "Contoso",
    clientId: "22222222-2222-2222-2222-222222222222",
    clientSecret,
    tenant: { tenantId: "11111111-1111-1111-1111-111111111111" },
    emailVerified: true,
    scopes: ["openid", "profile", "email", "User.Read"],
    providerOptions,
  };
}

const existingOrgProviders = {
  result: [
    { id: "idp-google", name: "Google", type: "PROVIDER_TYPE_OIDC", owner: "IDP_OWNER_TYPE_ORG" },
    { id: "idp-contoso", name: "Contoso", type: "PROVIDER_TYPE_AZURE_AD", owner: "IDP_OWNER_TYPE_ORG" },
  ],
};

Deno.test("creates OIDC and Entra ID providers in the target org with their credentials byte for byte", async () => {
  let ids: string[] = [];
  const requests = await recordZitadelRequests(
    {
      "POST /management/v1/idps/generic_oidc": { id: "idp-google" },
      "POST /management/v1/idps/azure": { id: "idp-contoso" },
    },
    providerCredentialFiles(" g$cret with spaces ", "c~$ecret\twith spaces"),
    async (client) => {
      ids = await convergeOrgIdentityProviders(client, "org-a", [googleProvider, contosoProvider]);
    },
  );
  deepStrictEqual(ids, ["idp-google", "idp-contoso"]);
  deepStrictEqual(requests, [
    ["POST", "/management/v1/idps/templates/_search", "org-a", orgProviderSearch],
    ["POST", "/management/v1/idps/generic_oidc", "org-a", googleProviderBody(" g$cret with spaces ")],
    ["POST", "/management/v1/idps/azure", "org-a", contosoProviderBody("c~$ecret\twith spaces")],
  ]);
});

Deno.test("updates existing providers with the rotated client secret", async () => {
  let ids: string[] = [];
  const requests = await recordZitadelRequests(
    { "POST /management/v1/idps/templates/_search": existingOrgProviders },
    providerCredentialFiles("rotated google", "rotated contoso"),
    async (client) => {
      ids = await convergeOrgIdentityProviders(client, "org-a", [googleProvider, contosoProvider]);
    },
  );
  deepStrictEqual(ids, ["idp-google", "idp-contoso"]);
  deepStrictEqual(requests, [
    ["POST", "/management/v1/idps/templates/_search", "org-a", orgProviderSearch],
    ["PUT", "/management/v1/idps/generic_oidc/idp-google", "org-a", googleProviderBody("rotated google")],
    ["PUT", "/management/v1/idps/azure/idp-contoso", "org-a", contosoProviderBody("rotated contoso")],
  ]);
});

Deno.test("refuses to overwrite a same-named provider of another type", async () => {
  const requests = await recordZitadelRequests(
    {
      "POST /management/v1/idps/templates/_search": {
        result: [{ id: "idp-google", name: "Google", type: "PROVIDER_TYPE_AZURE_AD", owner: "IDP_OWNER_TYPE_ORG" }],
      },
    },
    providerCredentialFiles("secret", "secret"),
    (client) =>
      rejects(convergeOrgIdentityProviders(client, "org-a", [googleProvider]), {
        message:
          "Identity provider Google in org org-a has type PROVIDER_TYPE_AZURE_AD, not PROVIDER_TYPE_OIDC; refusing to overwrite it",
      }),
  );
  deepStrictEqual(requests, [
    ["POST", "/management/v1/idps/templates/_search", "org-a", orgProviderSearch],
  ]);
});

Deno.test("creates no provider from an empty credential file", async () => {
  const requests = await recordZitadelRequests(
    {},
    providerCredentialFiles("", "secret"),
    (client) =>
      rejects(convergeOrgIdentityProviders(client, "org-a", [googleProvider]), {
        message: `The credential file ${googleProvider.clientSecretPath} of identity provider Google is empty`,
      }),
  );
  deepStrictEqual(requests, [
    ["POST", "/management/v1/idps/templates/_search", "org-a", orgProviderSearch],
  ]);
});

function credentialPath(name: string): string {
  return `/run/credentials/zitadel-configure.service/idp-example-com-${name}`;
}

interface ProviderKindCase {
  spec: IdentityProviderSpec;
  credentialFiles: Record<string, string>;
  endpoint: string;
  providerType: string;
  body: Record<string, unknown>;
}

function clientSecretFixture(name: string) {
  const paths = { clientIdPath: credentialPath(`${name}-client-id`), clientSecretPath: credentialPath(`${name}-client-secret`) };
  const credentials = { clientId: `${name} client`, clientSecret: `${name} $ecret` };
  return {
    paths,
    credentials,
    credentialFiles: { [paths.clientIdPath]: credentials.clientId, [paths.clientSecretPath]: credentials.clientSecret },
  };
}

const oauthEndpoints = {
  authorizationEndpoint: "https://forge.example.com/oauth/authorize",
  tokenEndpoint: "https://forge.example.com/oauth/token",
  userEndpoint: "https://forge.example.com/api/user",
};

const githubEnterpriseEndpoints = {
  authorizationEndpoint: "https://github.example.com/login/oauth/authorize",
  tokenEndpoint: "https://github.example.com/login/oauth/access_token",
  userEndpoint: "https://github.example.com/api/v3/user",
};

const applePrivateKey = btoa("-----BEGIN PRIVATE KEY-----\nMIGTAgEAMBMGByqGSM49\n-----END PRIVATE KEY-----\n");

function buildProviderKindCases(): ProviderKindCase[] {
  const oidc = clientSecretFixture("Upstream");
  const oauth = clientSecretFixture("Forge");
  const google = clientSecretFixture("Google");
  const gitlab = clientSecretFixture("GitLab");
  const gitlabSelfHosted = clientSecretFixture("GitLab-Internal");
  const github = clientSecretFixture("GitHub");
  const githubEnterprise = clientSecretFixture("GitHub-Corp");
  const entraId = clientSecretFixture("Contoso");
  const appleClientIdPath = credentialPath("Apple-client-id");
  const applePrivateKeyPath = credentialPath("Apple-private-key");
  return [
    {
      spec: {
        kind: IdentityProviderKind.Oidc,
        name: "Upstream",
        issuer: "https://auth.example.com",
        scopes: ["openid", "groups"],
        ...oidc.paths,
      },
      credentialFiles: oidc.credentialFiles,
      endpoint: "generic_oidc",
      providerType: "PROVIDER_TYPE_OIDC",
      body: {
        name: "Upstream",
        ...oidc.credentials,
        issuer: "https://auth.example.com",
        scopes: ["openid", "groups"],
        providerOptions,
        isIdTokenMapping: false,
        usePkce: true,
      },
    },
    {
      spec: {
        kind: IdentityProviderKind.OAuth,
        name: "Forge",
        ...oauthEndpoints,
        idAttribute: "uid",
        usePkce: false,
        scopes: ["read_user"],
        ...oauth.paths,
      },
      credentialFiles: oauth.credentialFiles,
      endpoint: "oauth",
      providerType: "PROVIDER_TYPE_OAUTH",
      body: {
        name: "Forge",
        ...oauth.credentials,
        ...oauthEndpoints,
        idAttribute: "uid",
        scopes: ["read_user"],
        providerOptions,
        usePkce: false,
      },
    },
    {
      spec: { kind: IdentityProviderKind.Google, name: "Google", scopes: ["openid", "profile", "email"], ...google.paths },
      credentialFiles: google.credentialFiles,
      endpoint: "google",
      providerType: "PROVIDER_TYPE_GOOGLE",
      body: { name: "Google", ...google.credentials, scopes: ["openid", "profile", "email"], providerOptions },
    },
    {
      spec: { kind: IdentityProviderKind.GitLab, name: "GitLab", scopes: ["openid", "profile", "email"], ...gitlab.paths },
      credentialFiles: gitlab.credentialFiles,
      endpoint: "gitlab",
      providerType: "PROVIDER_TYPE_GITLAB",
      body: { name: "GitLab", ...gitlab.credentials, scopes: ["openid", "profile", "email"], providerOptions },
    },
    {
      spec: {
        kind: IdentityProviderKind.GitLabSelfHosted,
        name: "GitLab-Internal",
        issuer: "https://gitlab.example.com",
        scopes: ["openid", "profile", "email"],
        ...gitlabSelfHosted.paths,
      },
      credentialFiles: gitlabSelfHosted.credentialFiles,
      endpoint: "gitlab_self_hosted",
      providerType: "PROVIDER_TYPE_GITLAB_SELF_HOSTED",
      body: {
        name: "GitLab-Internal",
        issuer: "https://gitlab.example.com",
        ...gitlabSelfHosted.credentials,
        scopes: ["openid", "profile", "email"],
        providerOptions,
      },
    },
    {
      spec: { kind: IdentityProviderKind.GitHub, name: "GitHub", scopes: ["read:user", "user:email"], ...github.paths },
      credentialFiles: github.credentialFiles,
      endpoint: "github",
      providerType: "PROVIDER_TYPE_GITHUB",
      body: { name: "GitHub", ...github.credentials, scopes: ["read:user", "user:email"], providerOptions },
    },
    {
      spec: {
        kind: IdentityProviderKind.GitHubEnterprise,
        name: "GitHub-Corp",
        ...githubEnterpriseEndpoints,
        scopes: ["read:user"],
        ...githubEnterprise.paths,
      },
      credentialFiles: githubEnterprise.credentialFiles,
      endpoint: "github_es",
      providerType: "PROVIDER_TYPE_GITHUB_ES",
      body: {
        name: "GitHub-Corp",
        ...githubEnterprise.credentials,
        ...githubEnterpriseEndpoints,
        scopes: ["read:user"],
        providerOptions,
      },
    },
    {
      spec: {
        kind: IdentityProviderKind.EntraId,
        name: "Contoso",
        tenantId: "11111111-1111-1111-1111-111111111111",
        scopes: ["openid", "profile", "email", "User.Read"],
        ...entraId.paths,
      },
      credentialFiles: entraId.credentialFiles,
      endpoint: "azure",
      providerType: "PROVIDER_TYPE_AZURE_AD",
      body: {
        name: "Contoso",
        ...entraId.credentials,
        tenant: { tenantId: "11111111-1111-1111-1111-111111111111" },
        emailVerified: true,
        scopes: ["openid", "profile", "email", "User.Read"],
        providerOptions,
      },
    },
    {
      spec: {
        kind: IdentityProviderKind.Apple,
        name: "Apple",
        teamId: "TEAM123456",
        keyId: "KEY1234567",
        scopes: ["name", "email"],
        clientIdPath: appleClientIdPath,
        privateKeyPath: applePrivateKeyPath,
      },
      credentialFiles: { [appleClientIdPath]: "com.example.signin", [applePrivateKeyPath]: applePrivateKey },
      endpoint: "apple",
      providerType: "PROVIDER_TYPE_APPLE",
      body: {
        name: "Apple",
        clientId: "com.example.signin",
        teamId: "TEAM123456",
        keyId: "KEY1234567",
        privateKey: applePrivateKey,
        scopes: ["name", "email"],
        providerOptions,
      },
    },
  ];
}

const providerKindCases = buildProviderKindCases();

const providerKindCredentialFiles = Object.assign({}, ...providerKindCases.map((c) => c.credentialFiles));

Deno.test("covers every identity provider kind", () => {
  deepStrictEqual(
    providerKindCases.map((c) => c.spec.kind).sort(),
    Object.values(IdentityProviderKind).sort(),
  );
});

Deno.test("creates a provider of every kind at its endpoint in the target org", async () => {
  let ids: string[] = [];
  const requests = await recordZitadelRequests(
    Object.fromEntries(
      providerKindCases.map((c) => [`POST /management/v1/idps/${c.endpoint}`, { id: `idp-${c.spec.name}` }]),
    ),
    providerKindCredentialFiles,
    async (client) => {
      ids = await convergeOrgIdentityProviders(client, "org-a", providerKindCases.map((c) => c.spec));
    },
  );
  deepStrictEqual(ids, providerKindCases.map((c) => `idp-${c.spec.name}`));
  deepStrictEqual(requests, [
    ["POST", "/management/v1/idps/templates/_search", "org-a", orgProviderSearch],
    ...providerKindCases.map((c): ZitadelRequest => ["POST", `/management/v1/idps/${c.endpoint}`, "org-a", c.body]),
  ]);
});

Deno.test("updates an existing provider of every kind at its endpoint in the target org", async () => {
  let ids: string[] = [];
  const requests = await recordZitadelRequests(
    {
      "POST /management/v1/idps/templates/_search": {
        result: providerKindCases.map((c) => ({
          id: `idp-${c.spec.name}`,
          name: c.spec.name,
          type: c.providerType,
          owner: "IDP_OWNER_TYPE_ORG",
        })),
      },
    },
    providerKindCredentialFiles,
    async (client) => {
      ids = await convergeOrgIdentityProviders(client, "org-b", providerKindCases.map((c) => c.spec));
    },
  );
  deepStrictEqual(ids, providerKindCases.map((c) => `idp-${c.spec.name}`));
  deepStrictEqual(requests, [
    ["POST", "/management/v1/idps/templates/_search", "org-b", orgProviderSearch],
    ...providerKindCases.map((c): ZitadelRequest => [
      "PUT",
      `/management/v1/idps/${c.endpoint}/idp-${c.spec.name}`,
      "org-b",
      c.body,
    ]),
  ]);
});

for (const [index, providerKindCase] of providerKindCases.entries()) {
  const otherType = providerKindCases[(index + 1) % providerKindCases.length]?.providerType ?? "";
  Deno.test(`refuses to overwrite a same-named provider of another type with a ${providerKindCase.spec.kind} provider`, async () => {
    const { spec } = providerKindCase;
    const requests = await recordZitadelRequests(
      {
        "POST /management/v1/idps/templates/_search": {
          result: [{ id: "idp-other", name: spec.name, type: otherType, owner: "IDP_OWNER_TYPE_ORG" }],
        },
      },
      providerKindCredentialFiles,
      (client) =>
        rejects(convergeOrgIdentityProviders(client, "org-a", [spec]), {
          message:
            `Identity provider ${spec.name} in org org-a has type ${otherType}, not ${providerKindCase.providerType}; refusing to overwrite it`,
        }),
    );
    deepStrictEqual(requests, [
      ["POST", "/management/v1/idps/templates/_search", "org-a", orgProviderSearch],
    ]);
  });
}

{
  const appleCase = providerKindCases.find((c) => c.spec.kind === IdentityProviderKind.Apple);
  if (appleCase === undefined || appleCase.spec.kind !== IdentityProviderKind.Apple) {
    throw new Error("The provider kind cases hold no Apple provider");
  }
  const appleSpec = appleCase.spec;

  for (
    const [defect, privateKey] of [
      ["the PEM text instead of its base64", "-----BEGIN PRIVATE KEY-----\nMIGTAgEA\n-----END PRIVATE KEY-----\n"],
      ["a line break", `${applePrivateKey.slice(0, 16)}\n${applePrivateKey.slice(16)}`],
      ["a trailing newline", `${applePrivateKey}\n`],
      ["URL-safe base64 characters", "LS0t_S1-"],
    ] as const
  ) {
    Deno.test(`creates no Apple provider from a private key with ${defect}`, async () => {
      const requests = await recordZitadelRequests(
        {},
        { ...appleCase.credentialFiles, [appleSpec.privateKeyPath]: privateKey },
        (client) =>
          rejects(convergeOrgIdentityProviders(client, "org-a", [appleSpec]), {
            message: `The credential file ${appleSpec.privateKeyPath} of identity provider Apple is not base64`,
          }),
      );
      deepStrictEqual(requests, [
        ["POST", "/management/v1/idps/templates/_search", "org-a", orgProviderSearch],
      ]);
    });
  }

  Deno.test("creates no Apple provider from an empty private key file", async () => {
    const requests = await recordZitadelRequests(
      {},
      { ...appleCase.credentialFiles, [appleSpec.privateKeyPath]: "" },
      (client) =>
        rejects(convergeOrgIdentityProviders(client, "org-a", [appleSpec]), {
          message: `The credential file ${appleSpec.privateKeyPath} of identity provider Apple is empty`,
        }),
    );
    deepStrictEqual(requests, [
      ["POST", "/management/v1/idps/templates/_search", "org-a", orgProviderSearch],
    ]);
  });
}

Deno.test("sends no request for an org without identity providers", async () => {
  let ids: string[] = ["unset"];
  const requests = await recordZitadelRequests({}, {}, async (client) => {
    ids = await convergeOrgIdentityProviders(client, "org-a", []);
  });
  deepStrictEqual(ids, []);
  deepStrictEqual(requests, []);
});

const externalOnlyLoginPolicy: OrgLoginPolicySpec = {
  allowUsernamePassword: false,
  allowRegister: false,
  allowExternalIdp: true,
  forceMfa: false,
  forceMfaLocalOnly: true,
  allowDomainDiscovery: false,
  mfaInitSkipLifetime: null,
};

Deno.test("creates a custom org login policy from the inherited one with its factors and providers", async () => {
  const requests = await recordZitadelRequests(
    {
      "GET /management/v1/policies/login": {
        policy: { ...undeclaredLoginPolicyFields, allowDomainDiscovery: true, isDefault: true },
      },
      "POST /management/v1/policies/login/second_factors/_search": { result: ["SECOND_FACTOR_TYPE_OTP"] },
      "POST /management/v1/policies/login/auth_factors/_search": {
        result: ["MULTI_FACTOR_TYPE_U2F_WITH_VERIFICATION"],
      },
    },
    {},
    (client) => convergeOrgLoginPolicy(client, "org-a", externalOnlyLoginPolicy, ["idp-google", "idp-contoso"]),
  );
  deepStrictEqual(requests, [
    ["GET", "/management/v1/policies/login", "org-a", undefined],
    ["POST", "/management/v1/policies/login/second_factors/_search", "org-a", {}],
    ["POST", "/management/v1/policies/login/auth_factors/_search", "org-a", {}],
    ["POST", "/management/v1/policies/login", "org-a", {
      ...undeclaredLoginPolicyUpdate,
      ...externalOnlyLoginPolicy,
      mfaInitSkipLifetime: undeclaredLoginPolicyFields.mfaInitSkipLifetime,
      secondFactors: ["SECOND_FACTOR_TYPE_OTP"],
      multiFactors: ["MULTI_FACTOR_TYPE_U2F_WITH_VERIFICATION"],
      idps: [
        { idpId: "idp-google", ownerType: "IDP_OWNER_TYPE_ORG" },
        { idpId: "idp-contoso", ownerType: "IDP_OWNER_TYPE_ORG" },
      ],
    }],
  ]);
});

Deno.test("links a new provider before turning off password login and unlinks only stale org providers", async () => {
  const requests = await recordZitadelRequests(
    {
      "GET /management/v1/policies/login": { policy: { ...undeclaredLoginPolicyFields, allowDomainDiscovery: true } },
      "POST /management/v1/policies/login/idps/_search": {
        result: [
          { idpId: "idp-old", idpName: "Old", idpType: "IDP_TYPE_OIDC" },
          { idpId: "idp-instance", idpName: "Instance", idpType: "IDP_TYPE_OIDC" },
        ],
      },
      "POST /management/v1/idps/templates/_search": {
        result: [
          { id: "idp-old", name: "Old", type: "PROVIDER_TYPE_OIDC", owner: "IDP_OWNER_TYPE_ORG" },
          { id: "idp-google", name: "Google", type: "PROVIDER_TYPE_OIDC", owner: "IDP_OWNER_TYPE_ORG" },
        ],
      },
    },
    {},
    (client) => convergeOrgLoginPolicy(client, "org-a", externalOnlyLoginPolicy, ["idp-google"]),
  );
  deepStrictEqual(requests, [
    ["GET", "/management/v1/policies/login", "org-a", undefined],
    ["POST", "/management/v1/policies/login/idps/_search", "org-a", {}],
    ["POST", "/management/v1/policies/login/idps", "org-a", { idpId: "idp-google", ownerType: "IDP_OWNER_TYPE_ORG" }],
    ["PUT", "/management/v1/policies/login", "org-a", {
      ...undeclaredLoginPolicyUpdate,
      ...externalOnlyLoginPolicy,
      mfaInitSkipLifetime: undeclaredLoginPolicyFields.mfaInitSkipLifetime,
    }],
    ["POST", "/management/v1/idps/templates/_search", "org-a", orgProviderSearch],
    ["DELETE", "/management/v1/policies/login/idps/idp-old", "org-a", undefined],
  ]);
});

Deno.test("leaves a converged custom org login policy untouched when proto3 omits its false booleans", async () => {
  const requests = await recordZitadelRequests(
    {
      "GET /management/v1/policies/login": {
        policy: { ...undeclaredLoginPolicyFields, allowUsernamePassword: false, allowExternalIdp: true },
      },
      "POST /management/v1/policies/login/idps/_search": {
        result: [{ idpId: "idp-google", idpName: "Google", idpType: "IDP_TYPE_OIDC" }],
      },
    },
    {},
    (client) =>
      convergeOrgLoginPolicy(client, "org-a", {
        allowUsernamePassword: false,
        allowRegister: false,
        allowExternalIdp: true,
        forceMfa: false,
        forceMfaLocalOnly: false,
        allowDomainDiscovery: false,
        mfaInitSkipLifetime: null,
      }, ["idp-google"]),
  );
  deepStrictEqual(requests, [
    ["GET", "/management/v1/policies/login", "org-a", undefined],
    ["POST", "/management/v1/policies/login/idps/_search", "org-a", {}],
  ]);
});

const inheritedLoginPolicyResponses = {
  "POST /management/v1/policies/login/second_factors/_search": { result: [] },
  "POST /management/v1/policies/login/auth_factors/_search": { result: [] },
};

function customOrgLoginPolicyCreation(mfaInitSkipLifetime: string | undefined): ZitadelRequest[] {
  const { mfaInitSkipLifetime: _, ...declaredFields } = { ...undeclaredLoginPolicyUpdate, ...externalOnlyLoginPolicy };
  return [
    ["GET", "/management/v1/policies/login", "org-a", undefined],
    ["POST", "/management/v1/policies/login/second_factors/_search", "org-a", {}],
    ["POST", "/management/v1/policies/login/auth_factors/_search", "org-a", {}],
    ["POST", "/management/v1/policies/login", "org-a", {
      ...declaredFields,
      ...(mfaInitSkipLifetime === undefined ? {} : { mfaInitSkipLifetime }),
      secondFactors: [],
      multiFactors: [],
      idps: [{ idpId: "idp-google", ownerType: "IDP_OWNER_TYPE_ORG" }],
    }],
  ];
}

for (
  const [change, inheritedMfaInitSkipLifetime, desired, created] of [
    ["keeps the inherited MFA setup skip lifetime", "2592000s", null, "2592000s"],
    ["overrides the inherited MFA setup skip lifetime", "2592000s", "86400s", "86400s"],
    ["turns off the MFA setup prompt inherited as zero", undefined, "0s", undefined],
    ["turns off the inherited MFA setup prompt", "2592000s", "0s", "0s"],
  ] as const
) {
  Deno.test(`creates a custom org login policy that ${change}`, async () => {
    const requests = await recordZitadelRequests(
      {
        ...inheritedLoginPolicyResponses,
        "GET /management/v1/policies/login": {
          policy: { ...undeclaredLoginPolicyFields, mfaInitSkipLifetime: inheritedMfaInitSkipLifetime, isDefault: true },
        },
      },
      {},
      (client) =>
        convergeOrgLoginPolicy(client, "org-a", { ...externalOnlyLoginPolicy, mfaInitSkipLifetime: desired }, [
          "idp-google",
        ]),
    );
    deepStrictEqual(requests, customOrgLoginPolicyCreation(created));
  });
}

const linkedGoogleProvider = {
  "POST /management/v1/policies/login/idps/_search": {
    result: [{ idpId: "idp-google", idpName: "Google", idpType: "IDP_TYPE_OIDC" }],
  },
};

const customOrgLoginPolicyFields = {
  ...undeclaredLoginPolicyFields,
  allowUsernamePassword: false,
  allowExternalIdp: true,
  forceMfaLocalOnly: true,
};

for (
  const [change, currentMfaInitSkipLifetime, desired] of [
    ["no declared MFA setup skip lifetime", "2592000s", null],
    ["a declared zero MFA setup skip lifetime that proto3 omits", undefined, "0s"],
    ["a declared MFA setup skip lifetime that matches", "86400s", "86400s"],
  ] as const
) {
  Deno.test(`leaves a custom org login policy untouched with ${change}`, async () => {
    const requests = await recordZitadelRequests(
      {
        ...linkedGoogleProvider,
        "GET /management/v1/policies/login": {
          policy: { ...customOrgLoginPolicyFields, mfaInitSkipLifetime: currentMfaInitSkipLifetime },
        },
      },
      {},
      (client) =>
        convergeOrgLoginPolicy(client, "org-a", { ...externalOnlyLoginPolicy, mfaInitSkipLifetime: desired }, [
          "idp-google",
        ]),
    );
    deepStrictEqual(requests, [
      ["GET", "/management/v1/policies/login", "org-a", undefined],
      ["POST", "/management/v1/policies/login/idps/_search", "org-a", {}],
    ]);
  });
}

for (
  const [change, currentMfaInitSkipLifetime, desired] of [
    ["turns off the MFA setup prompt", "2592000s", "0s"],
    ["restores the MFA setup skip lifetime over a zero one that proto3 omits", undefined, "86400s"],
  ] as const
) {
  Deno.test(`updates a custom org login policy that ${change}`, async () => {
    const requests = await recordZitadelRequests(
      {
        ...linkedGoogleProvider,
        "GET /management/v1/policies/login": {
          policy: { ...customOrgLoginPolicyFields, mfaInitSkipLifetime: currentMfaInitSkipLifetime },
        },
      },
      {},
      (client) =>
        convergeOrgLoginPolicy(client, "org-a", { ...externalOnlyLoginPolicy, mfaInitSkipLifetime: desired }, [
          "idp-google",
        ]),
    );
    deepStrictEqual(requests, [
      ["GET", "/management/v1/policies/login", "org-a", undefined],
      ["POST", "/management/v1/policies/login/idps/_search", "org-a", {}],
      ["PUT", "/management/v1/policies/login", "org-a", {
        ...undeclaredLoginPolicyUpdate,
        ...externalOnlyLoginPolicy,
        mfaInitSkipLifetime: desired,
      }],
    ]);
  });
}
