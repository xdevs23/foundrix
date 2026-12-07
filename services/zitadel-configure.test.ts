import { deepStrictEqual, rejects } from "node:assert/strict";
import {
  convergeOrgBranding,
  convergeOrgPasswordComplexity,
  convergeSamlApps,
  type DesiredState,
  type ProjectSpec,
  type SamlAppClient,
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
