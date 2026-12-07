import { deepStrictEqual, rejects, throws } from "node:assert/strict";
import {
  type AppConsumerSpec,
  convergeLoginPolicy,
  convergeOrgBranding,
  convergeOrgPasswordComplexity,
  convergeSamlApps,
  type DesiredState,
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
    { ...currentLoginPolicy, ...defaultLoginPolicy, forceMfa: true },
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
      ["PUT", "/admin/v1/policies/login", { ...undeclaredLoginPolicyUpdate, ...desired }],
    ]);
  });
}

Deno.test("enables domain discovery that proto3 omits as false", async () => {
  const { allowDomainDiscovery: _, ...withoutDomainDiscovery } = currentLoginPolicy;
  const requests = await recordLoginPolicyRequests(withoutDomainDiscovery, defaultLoginPolicy);
  deepStrictEqual(requests, [
    ["GET", "/admin/v1/policies/login", undefined],
    ["PUT", "/admin/v1/policies/login", { ...undeclaredLoginPolicyUpdate, ...defaultLoginPolicy }],
  ]);
});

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
