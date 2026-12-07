{
  lib,
  pkgs,
  config,
  namespaced,
  namespacedCfg,
  foundrixModules,
  ...
}:
let
  cfg = namespacedCfg __curPos;
  python3 = pkgs.python3.withPackages (_: [ ]);

  patPath = "/var/lib/zitadel/admin.pat";

  consumerCredentialsDir = "/run/zitadel-clients";

  nullableOption =
    type: default: description:
    lib.mkOption {
      type = lib.types.nullOr type;
      inherit default description;
    };

  passwordComplexityType = lib.types.submodule {
    options = {
      minLength = lib.mkOption {
        type = lib.types.int;
        default = 8;
        description = "Minimum password length";
      };
      hasNumber = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Require at least one digit";
      };
      hasSymbol = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Require at least one symbol";
      };
      hasLowercase = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Require at least one lowercase letter";
      };
      hasUppercase = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Require at least one uppercase letter";
      };
    };
  };

  brandingType = lib.types.submodule {
    options = {
      themeMode = lib.mkOption {
        type = lib.types.enum [
          "auto"
          "light"
          "dark"
        ];
        default = "auto";
        description = "Theme mode restriction (auto = user chooses)";
      };
      primaryColor = lib.mkOption {
        type = lib.types.str;
        default = "#2073c4";
        description = "Primary color (hex)";
      };
      backgroundColor = lib.mkOption {
        type = lib.types.str;
        default = "#fafafa";
        description = "Background color for light mode (hex)";
      };
      warnColor = lib.mkOption {
        type = lib.types.str;
        default = "#cd3d56";
        description = "Warning color for light mode (hex)";
      };
      fontColor = lib.mkOption {
        type = lib.types.str;
        default = "#000000";
        description = "Font color for light mode (hex)";
      };
      primaryColorDark = lib.mkOption {
        type = lib.types.str;
        default = "#2073c4";
        description = "Primary color for dark mode (hex)";
      };
      backgroundColorDark = lib.mkOption {
        type = lib.types.str;
        default = "#111827";
        description = "Background color for dark mode (hex)";
      };
      warnColorDark = lib.mkOption {
        type = lib.types.str;
        default = "#ff3b5b";
        description = "Warning color for dark mode (hex)";
      };
      fontColorDark = lib.mkOption {
        type = lib.types.str;
        default = "#ffffff";
        description = "Font color for dark mode (hex)";
      };
      hideLoginNameSuffix = lib.mkOption {
        type = lib.types.bool;
        default = false;
        description = "Hide the org domain suffix on the login form";
      };
      disableWatermark = lib.mkOption {
        type = lib.types.bool;
        default = false;
        description = "Disable the ZITADEL watermark on the login page";
      };
      logoUrl = lib.mkOption {
        type = lib.types.nullOr lib.types.path;
        default = null;
        description = "Logo image for light mode (path to image file)";
      };
      logoUrlDark = lib.mkOption {
        type = lib.types.nullOr lib.types.path;
        default = null;
        description = "Logo image for dark mode (path to image file)";
      };
      iconUrl = lib.mkOption {
        type = lib.types.nullOr lib.types.path;
        default = null;
        description = "Icon image for light mode (path to image file)";
      };
      iconUrlDark = lib.mkOption {
        type = lib.types.nullOr lib.types.path;
        default = null;
        description = "Icon image for dark mode (path to image file)";
      };
      fontUrl = lib.mkOption {
        type = lib.types.nullOr lib.types.path;
        default = null;
        description = "Custom font file for the login interface (TTF, OTF, WOFF, WOFF2)";
      };
    };
  };

  themeModeToInt =
    mode:
    {
      auto = 1;
      light = 3;
      dark = 2;
    }
    .${mode};

  forceMfaFlags =
    mode:
    {
      off = {
        forceMfa = false;
        forceMfaLocalOnly = false;
      };
      local = {
        forceMfa = false;
        forceMfaLocalOnly = true;
      };
      all = {
        forceMfa = true;
        forceMfaLocalOnly = false;
      };
    }
    .${mode};

  mfaFlags = forceMfaFlags cfg.policies.loginPolicy.forceMfa;

  secretGeneratorType = lib.types.submodule {
    options = {
      expirationMinutes = lib.mkOption {
        type = lib.types.int;
        description = "Expiration time in minutes";
      };
      length = lib.mkOption {
        type = lib.types.int;
        description = "Length of the generated secret";
      };
      includeDigits = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Include digits (0-9)";
      };
      includeSymbols = lib.mkOption {
        type = lib.types.bool;
        default = false;
        description = "Include symbols";
      };
      includeLowerLetters = lib.mkOption {
        type = lib.types.bool;
        default = false;
        description = "Include lowercase letters";
      };
      includeUpperLetters = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Include uppercase letters";
      };
    };
  };

  loginSwitchOptions = defaults: {
    allowRegister = lib.mkOption {
      type = lib.types.bool;
      default = defaults.allowRegister;
      description = "Allow self-registration of new users";
    };
    forceMfa = lib.mkOption {
      type = lib.types.enum [
        "off"
        "local"
        "all"
      ];
      default = defaults.forceMfa;
      description = ''
        Which logins require a second factor.

        - `"off"`: do not require a second factor.
        - `"local"`: require a second factor only on logins Zitadel checks
          itself (such as password), letting external identity providers
          handle their own MFA.
        - `"all"`: require a second factor on every login.
      '';
    };
    allowDomainDiscovery = lib.mkOption {
      type = lib.types.bool;
      default = defaults.allowDomainDiscovery;
      description = ''
        Match the `@domain` suffix of an unknown login name against
        verified organization domains and route to that organization's
        login policy.
      '';
    };
    mfaInitSkipLifetimeHours = lib.mkOption {
      type = lib.types.nullOr lib.types.ints.unsigned;
      default = defaults.mfaInitSkipLifetimeHours;
      description = ''
        How long (in hours) a skipped second-factor setup lasts before Zitadel
        prompts again. Setting `0` disables the optional setup prompt completely
        so Zitadel shows it only where the login policy requires a second factor.
        `null` leaves the existing value in Zitadel unchanged.
      '';
    };
  };

  orgLoginSwitchOptions = lib.mapAttrs (
    name: option:
    option
    // {
      defaultText = lib.literalExpression "config.foundrix.services.zitadel.policies.loginPolicy.${name}";
    }
  ) (loginSwitchOptions cfg.policies.loginPolicy);

  httpsUrlOption =
    { description, example }:
    lib.mkOption {
      type = lib.types.strMatching "https://.+";
      inherit description example;
    };

  scopesOption =
    default:
    lib.mkOption {
      type = lib.types.listOf lib.types.str;
      inherit default;
      description = "Scopes requested from the identity provider.";
    };

  openIdConnectScopes = [
    "openid"
    "profile"
    "email"
  ];

  gitHubScopes = [
    "read:user"
    "user:email"
  ];

  oauthEndpointOptions = examples: {
    authorizationEndpoint = httpsUrlOption {
      description = "Authorization endpoint URL.";
      example = examples.authorizationEndpoint;
    };
    tokenEndpoint = httpsUrlOption {
      description = "Token endpoint URL.";
      example = examples.tokenEndpoint;
    };
    userEndpoint = httpsUrlOption {
      description = "Endpoint URL returning the signed-in user.";
      example = examples.userEndpoint;
    };
  };

  oauthClientCredentials = [
    {
      field = "CLIENT_ID";
      credentialSuffix = "client-id";
      description = "OAuth2 / OIDC client ID";
      sensitive = false;
      jsonKey = "clientIdPath";
    }
    {
      field = "CLIENT_SECRET";
      credentialSuffix = "client-secret";
      description = "OAuth2 / OIDC client secret";
      sensitive = true;
      jsonKey = "clientSecretPath";
    }
  ];

  appleClientCredentials = [
    {
      field = "CLIENT_ID";
      credentialSuffix = "client-id";
      description = "App ID or Services ID";
      sensitive = false;
      jsonKey = "clientIdPath";
    }
    {
      field = "PRIVATE_KEY_BASE64";
      credentialSuffix = "private-key";
      description = "Sign in with Apple private key file (.p8), base64-encoded on a single line";
      sensitive = true;
      jsonKey = "privateKeyPath";
    }
  ];

  # Tenant selectors that admit accounts of any Microsoft tenant instead of
  # one: https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols#endpoints
  # (checked 2026-12-07).
  multiTenantEntraIdSelectors = [
    "common"
    "organizations"
    "consumers"
  ];

  identityProviderKinds = lib.mapAttrs (_: providerKind: { assertions = _: [ ]; } // providerKind) {
    oidc = {
      kind = "oidc";
      description = "Generic OpenID Connect identity provider.";
      options = {
        issuer = httpsUrlOption {
          description = "OpenID Connect issuer URL.";
          example = "https://auth.example.com";
        };
        scopes = scopesOption openIdConnectScopes;
      };
      credentials = oauthClientCredentials;
      egressHosts = [ ];
      serialize = settings: { inherit (settings) issuer scopes; };
    };

    oauth = {
      kind = "oauth";
      description = "Generic OAuth 2.0 identity provider.";
      options =
        oauthEndpointOptions {
          authorizationEndpoint = "https://auth.example.com/oauth/authorize";
          tokenEndpoint = "https://auth.example.com/oauth/token";
          userEndpoint = "https://auth.example.com/api/user";
        }
        // {
          idAttribute = lib.mkOption {
            type = lib.types.str;
            description = "Attribute of the user endpoint response holding the unique user ID.";
            example = "id";
          };
          usePkce = lib.mkOption {
            type = lib.types.bool;
            default = true;
            description = "Use PKCE in the authorization code flow.";
          };
          scopes = scopesOption openIdConnectScopes;
        };
      credentials = oauthClientCredentials;
      egressHosts = [ ];
      assertions = entry: [
        {
          assertion = entry.settings.idAttribute != "";
          message = "${identityProviderSettingsOption entry}.idAttribute must name the attribute holding the unique user ID.";
        }
      ];
      serialize = settings: {
        inherit (settings)
          authorizationEndpoint
          tokenEndpoint
          userEndpoint
          idAttribute
          usePkce
          scopes
          ;
      };
    };

    google = {
      kind = "google";
      description = "Google identity provider.";
      options.scopes = scopesOption openIdConnectScopes;
      credentials = oauthClientCredentials;
      # Endpoints listed by https://accounts.google.com/.well-known/openid-configuration
      # (checked 2026-12-07).
      egressHosts = [
        "accounts.google.com"
        "oauth2.googleapis.com"
        "www.googleapis.com"
        "openidconnect.googleapis.com"
      ];
      serialize = settings: { inherit (settings) scopes; };
    };

    gitlab = {
      kind = "gitlab";
      description = "GitLab.com identity provider.";
      options.scopes = scopesOption openIdConnectScopes;
      credentials = oauthClientCredentials;
      egressHosts = [ "gitlab.com" ];
      serialize = settings: { inherit (settings) scopes; };
    };

    gitlabSelfHosted = {
      kind = "gitlab-self-hosted";
      description = "Self-hosted GitLab identity provider.";
      options = {
        issuer = httpsUrlOption {
          description = "URL of the GitLab instance.";
          example = "https://gitlab.example.com";
        };
        scopes = scopesOption openIdConnectScopes;
      };
      credentials = oauthClientCredentials;
      egressHosts = [ ];
      serialize = settings: { inherit (settings) issuer scopes; };
    };

    github = {
      kind = "github";
      description = "GitHub.com identity provider.";
      options.scopes = scopesOption gitHubScopes;
      credentials = oauthClientCredentials;
      egressHosts = [
        "github.com"
        "api.github.com"
      ];
      serialize = settings: { inherit (settings) scopes; };
    };

    githubEnterprise = {
      kind = "github-enterprise";
      description = "GitHub Enterprise Server identity provider.";
      options =
        oauthEndpointOptions {
          authorizationEndpoint = "https://github.example.com/login/oauth/authorize";
          tokenEndpoint = "https://github.example.com/login/oauth/access_token";
          userEndpoint = "https://github.example.com/api/v3/user";
        }
        // {
          scopes = scopesOption gitHubScopes;
        };
      credentials = oauthClientCredentials;
      egressHosts = [ ];
      serialize = settings: {
        inherit (settings)
          authorizationEndpoint
          tokenEndpoint
          userEndpoint
          scopes
          ;
      };
    };

    entraId = {
      kind = "entra-id";
      description = "Entra ID identity provider.";
      options = {
        tenantId = lib.mkOption {
          type = lib.types.str;
          description = "Entra ID tenant ID or verified tenant domain.";
          example = "00000000-0000-0000-0000-000000000000";
        };
        scopes = scopesOption (openIdConnectScopes ++ [ "User.Read" ]);
      };
      credentials = oauthClientCredentials;
      egressHosts = [
        "login.microsoftonline.com"
        "graph.microsoft.com"
      ];
      assertions = entry: [
        {
          assertion =
            entry.settings.tenantId != ""
            && !(lib.elem (lib.toLower entry.settings.tenantId) multiTenantEntraIdSelectors);
          message = "${identityProviderSettingsOption entry}.tenantId must name a single tenant by ID or verified domain. ${
            lib.concatMapStringsSep ", " builtins.toJSON multiTenantEntraIdSelectors
          } would let accounts outside that tenant sign in.";
        }
      ];
      serialize = settings: { inherit (settings) tenantId scopes; };
    };

    apple = {
      kind = "apple";
      description = "Sign in with Apple identity provider.";
      options = {
        teamId = lib.mkOption {
          type = lib.types.strMatching "[A-Za-z0-9]{10}";
          description = "Apple Developer team ID.";
          example = "ABCDE12345";
        };
        keyId = lib.mkOption {
          type = lib.types.strMatching "[A-Za-z0-9]{10}";
          description = "ID of the Sign in with Apple private key.";
          example = "ABCDE12345";
        };
        scopes = scopesOption [
          "name"
          "email"
        ];
      };
      credentials = appleClientCredentials;
      egressHosts = [ "appleid.apple.com" ];
      serialize = settings: { inherit (settings) teamId keyId scopes; };
    };
  };

  identityProviderType = lib.types.attrTag (
    lib.mapAttrs (
      _: providerKind:
      lib.mkOption {
        type = lib.types.submodule { inherit (providerKind) options; };
        inherit (providerKind) description;
      }
    ) identityProviderKinds
  );

  orgLoginPolicyType = lib.types.submodule {
    options = {
      allowUsernamePassword = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = ''
          Allow local username and password sign-in in this organization.
          Setting this to false requires at least one declared identityProvider.
          With one identity provider and password login disabled, Zitadel sends
          sign-in for this organization directly to that provider.
        '';
      };
    }
    // orgLoginSwitchOptions;
  };

  orgSettingsType = lib.types.submodule {
    options = {
      passwordComplexity =
        nullableOption passwordComplexityType null
          "Password complexity policy for this organization. Null inherits the Zitadel default.";
      branding =
        nullableOption brandingType null
          "Login UI branding for this organization. Null inherits the Zitadel default.";
      identityProviders = lib.mkOption {
        type = lib.types.attrsOf identityProviderType;
        default = { };
        description = "External identity providers for members of this organization. Attribute names are the provider names in Zitadel.";
      };
      loginPolicy =
        nullableOption orgLoginPolicyType null
          "Custom login policy for this organization. When null and identityProviders is non-empty, a custom login policy is still created allowing external IdPs with password login enabled and instance policy defaults.";
    };
  };

  sanitizeCredentialName = lib.stringAsChars (
    c: if builtins.match "[A-Za-z0-9_-]" c != null then c else "-"
  );

  identityProviderEntriesOf =
    domain: org:
    lib.mapAttrsToList (
      name: idp:
      let
        tag = lib.head (lib.attrNames idp);
        key = "${sanitizeCredentialName domain}-${name}";
      in
      {
        inherit
          domain
          name
          tag
          key
          ;
        settings = idp.${tag};
        providerKind = identityProviderKinds.${tag};
        secretName = "zitadel-idp-${key}";
      }
    ) org.identityProviders;

  identityProviderEntries = lib.concatLists (
    lib.mapAttrsToList identityProviderEntriesOf cfg.orgDomains
  );

  hasIdentityProviders = identityProviderEntries != [ ];

  duplicateIdentityProviderKeys = lib.attrNames (
    lib.filterAttrs (_: entries: lib.length entries > 1) (
      lib.groupBy (entry: entry.key) identityProviderEntries
    )
  );

  identityProviderOption =
    entry: "foundrix.services.zitadel.orgDomains.${entry.domain}.identityProviders.${entry.name}";

  identityProviderSettingsOption = entry: "${identityProviderOption entry}.${entry.tag}";

  identityProviderSecret =
    entry: config.foundrix.services.operator-secrets.secrets.${entry.secretName};

  identityProviderCredentialName =
    entry: credential: "idp-${entry.key}-${credential.credentialSuffix}";

  identityProviderCredentialPath =
    entry: credential:
    "/run/credentials/${cfg.configureService}/${identityProviderCredentialName entry credential}";

  identityProviderEgressHosts = lib.unique (
    lib.concatMap (entry: entry.providerKind.egressHosts) identityProviderEntries
  );

  serializeIdentityProvider =
    entry:
    entry.providerKind.serialize entry.settings
    // lib.listToAttrs (
      map (
        credential: lib.nameValuePair credential.jsonKey (identityProviderCredentialPath entry credential)
      ) entry.providerKind.credentials
    )
    // {
      inherit (entry.providerKind) kind;
      inherit (entry) name;
    };

  serializeMfaInitSkipLifetime = hours: if hours == null then null else "${toString (hours * 3600)}s";

  serializeOrgLoginPolicy =
    org:
    let
      lp =
        if org.loginPolicy != null then
          org.loginPolicy
        else
          {
            allowUsernamePassword = true;
            inherit (cfg.policies.loginPolicy)
              allowRegister
              forceMfa
              allowDomainDiscovery
              mfaInitSkipLifetimeHours
              ;
          };
      orgMfa = forceMfaFlags lp.forceMfa;
    in
    if org.identityProviders == { } && org.loginPolicy == null then
      null
    else
      {
        inherit (lp) allowUsernamePassword allowRegister allowDomainDiscovery;
        allowExternalIdp = (org.identityProviders != { }) || cfg.policies.loginPolicy.allowExternalIdp;
        inherit (orgMfa) forceMfa forceMfaLocalOnly;
        mfaInitSkipLifetime = serializeMfaInitSkipLifetime lp.mfaInitSkipLifetimeHours;
      };

  serializePasswordComplexity = pc: {
    inherit (pc)
      minLength
      hasUppercase
      hasLowercase
      hasNumber
      hasSymbol
      ;
  };

  serializeBranding = b: {
    inherit (b)
      primaryColor
      backgroundColor
      warnColor
      fontColor
      primaryColorDark
      backgroundColorDark
      warnColorDark
      fontColorDark
      hideLoginNameSuffix
      disableWatermark
      ;
    themeMode = themeModeToInt b.themeMode;
    logoUrl = if b.logoUrl != null then toString b.logoUrl else null;
    logoUrlDark = if b.logoUrlDark != null then toString b.logoUrlDark else null;
    iconUrl = if b.iconUrl != null then toString b.iconUrl else null;
    iconUrlDark = if b.iconUrlDark != null then toString b.iconUrlDark else null;
    fontUrl = if b.fontUrl != null then toString b.fontUrl else null;
  };

  serializeSecretGenerator = sg: {
    inherit (sg)
      length
      includeDigits
      includeSymbols
      includeLowerLetters
      includeUpperLetters
      ;
    expirySeconds = sg.expirationMinutes * 60;
  };

  roleType = lib.types.submodule {
    options.displayName = lib.mkOption {
      type = lib.types.str;
      description = "Human-readable display name for this role";
    };
  };

  actionType = lib.types.submodule {
    options = {
      script = lib.mkOption {
        type = lib.types.str;
        description = ''
          JavaScript function body for the Zitadel Action (v1).
          The function name must match the action's attribute name.
        '';
      };

      triggers = lib.mkOption {
        type = lib.types.listOf (
          lib.types.submodule {
            options = {
              flowType = lib.mkOption {
                type = lib.types.enum [
                  "complementToken"
                  "externalAuthentication"
                  "internalAuthentication"
                  "complementSAMLResponse"
                ];
                description = "The flow type this action is triggered on";
              };
              triggerType = lib.mkOption {
                type = lib.types.enum [
                  "postAuthentication"
                  "preCreation"
                  "postCreation"
                  "preUserinfoCreation"
                  "preAccessTokenCreation"
                  "preSAMLResponseCreation"
                ];
                description = "The specific trigger within the flow";
              };
            };
          }
        );
        description = "Flow/trigger combinations this action should be wired to";
      };

      timeout = lib.mkOption {
        type = lib.types.str;
        default = "10s";
        description = "Maximum execution time for this action";
      };

      allowedToFail = lib.mkOption {
        type = lib.types.bool;
        default = false;
        description = "Whether action failure should be non-fatal";
      };
    };
  };

  appType = lib.types.submodule (
    { name, config, ... }:
    {
      options = {
        type = lib.mkOption {
          type = lib.types.enum [
            "confidential"
            "public"
          ];
          description = ''
            OIDC app type.
            `confidential` apps have a client secret (server-side, e.g. oauth2-proxy).
            `public` apps use PKCE only (browser-based, e.g. SPAs).
          '';
        };

        redirectUris = lib.mkOption {
          type = lib.types.listOf lib.types.str;
          description = "OAuth2 redirect URIs";
        };

        postLogoutRedirectUris = lib.mkOption {
          type = lib.types.listOf lib.types.str;
          default = [ ];
          description = "Post-logout redirect URIs (primarily for public apps)";
        };

        accessTokenType = lib.mkOption {
          type = lib.types.enum [
            "bearer"
            "jwt"
          ];
          default = "bearer";
          description = ''
            Access token format issued by Zitadel for this app.
            `bearer` issues opaque tokens (default).
            `jwt` issues signed JWT access tokens.
          '';
        };

        grantTypes = lib.mkOption {
          type = lib.types.nonEmptyListOf (
            lib.types.enum [
              "authorization-code"
              "implicit"
              "refresh-token"
              "device-code"
              "token-exchange"
            ]
          );
          default = [ "authorization-code" ];
          description = ''
            OAuth2 grant types this app may use. Zitadel rejects any grant the
            app does not list with `unauthorized_client`, and the configure
            script rewrites this on every run — so a grant enabled by hand in
            the console is reverted on the next deploy and belongs here
            instead.

            `token-exchange` additionally requires the instance to permit
            impersonation; the grant alone is not enough.
          '';
          example = [
            "authorization-code"
            "token-exchange"
          ];
        };

        outputPath = lib.mkOption {
          type = lib.types.str;
          default =
            if config.type == "confidential" then
              "/var/credentials/zitadel-${name}-creds.env"
            else
              "/run/zitadel/${name}-client-id";
          defaultText = ''
            Confidential: /var/credentials/zitadel-<name>-creds.env
            Public: /run/zitadel/<name>-client-id
          '';
          description = ''
            Path where the configure script writes credentials.
            Confidential apps get an env file with CLIENT_ID and CLIENT_SECRET.
            Public apps get a file containing just the client ID.

            Confidential apps default to a PERSISTENT path: Zitadel cannot
            read a client secret back, so converge reuses the stored one to
            stay idempotent. On a tmpfs path every reboot would lose it and
            force a regeneration, invalidating every consumer's copy.
          '';
        };

        consumer = lib.mkOption {
          type = lib.types.nullOr (
            lib.types.submodule {
              options = {
                service = lib.mkOption {
                  type = lib.types.strMatching "[^/]+\\.service";
                  description = "Systemd service unit that uses this confidential app (e.g. \"grafana.service\").";
                  example = "grafana.service";
                };

                clientIdVar = lib.mkOption {
                  type = lib.types.strMatching "[A-Za-z_][A-Za-z0-9_]*";
                  description = "Environment variable name holding the OIDC client ID.";
                  example = "GF_AUTH_GENERIC_OAUTH_CLIENT_ID";
                };

                user = lib.mkOption {
                  type = lib.types.str;
                  description = "System account the service runs as; owns the client secret file (mode 0400).";
                  example = "grafana";
                };

                clientIdEnvPath = lib.mkOption {
                  type = lib.types.str;
                  readOnly = true;
                  default = "${consumerCredentialsDir}/${name}.env";
                  defaultText = lib.literalExpression ''"/run/zitadel-clients/''${name}.env"'';
                  description = "Path to the env file setting `<clientIdVar>=<clientId>` (attached to `service` via `EnvironmentFile=`).";
                };

                clientSecretPath = lib.mkOption {
                  type = lib.types.str;
                  readOnly = true;
                  default = "${consumerCredentialsDir}/${name}.secret";
                  defaultText = lib.literalExpression ''"/run/zitadel-clients/''${name}.secret"'';
                  description = "Path to the raw client secret file (mode 0400, owned by `user`, no trailing newline).";
                };
              };
            }
          );
          default = null;
          description = ''
            Optional consumer wiring for a confidential app. Orders the service
            after `zitadel-configure.service`, injects the client ID via
            `EnvironmentFile=`, and writes the raw client secret to a file readable
            only by `user`.
          '';
        };
      };
    }
  );

  samlAppType = lib.types.submodule {
    options.metadataUrl = lib.mkOption {
      type = lib.types.str;
      description = ''
        URL of the metadata published by the SAML service provider. Zitadel
        reads the metadata from it whenever the app is created or updated.
      '';
      example = "https://api.example.com/auth/v1/sso/saml/metadata";
    };
  };

  projectType = lib.types.submodule {
    options = {
      apps = lib.mkOption {
        type = lib.types.attrsOf appType;
        default = { };
        description = "OIDC applications to create within this project";
      };

      samlApps = lib.mkOption {
        type = lib.types.attrsOf samlAppType;
        default = { };
        description = "SAML applications to create within this project";
      };

      roles = lib.mkOption {
        type = lib.types.attrsOf roleType;
        default = { };
        description = "Project roles to create";
      };

      userGrants = lib.mkOption {
        type = lib.types.attrsOf (lib.types.listOf lib.types.str);
        default = { };
        description = "Map of username → list of role keys to grant";
        example = {
          admin = [
            "mail-admin"
          ];
        };
      };
    };
  };

  hasSamlApps = lib.any (project: project.samlApps != { }) (lib.attrValues cfg.projects);

  consumerApps = lib.concatLists (
    lib.mapAttrsToList (
      projectName: project:
      lib.mapAttrsToList (appName: app: { inherit projectName appName app; }) (
        lib.filterAttrs (_: app: app.consumer != null) project.apps
      )
    ) cfg.projects
  );

  hasConsumerApps = consumerApps != [ ];

  duplicateConsumerAppNames = lib.attrNames (
    lib.filterAttrs (_: apps: lib.length apps > 1) (lib.groupBy (c: c.appName) consumerApps)
  );

  consumerAppOption =
    c: "foundrix.services.zitadel.projects.${c.projectName}.apps.${c.appName}.consumer";

  wireConsumerService = c: {
    ${lib.removeSuffix ".service" c.app.consumer.service} = {
      requires = [ cfg.configureService ];
      after = [ cfg.configureService ];
      serviceConfig.EnvironmentFile = lib.mkAfter [ c.app.consumer.clientIdEnvPath ];
    };
  };

  configureWritablePaths = [
    "/run/zitadel"
    "/var/credentials"
  ]
  ++ lib.optional hasConsumerApps consumerCredentialsDir;

  dbPasswordSecret = config.foundrix.services.secrets."postgres-${cfg.database.name}-user-password";

  # Served from disk rather than inlined into the Caddyfile with `respond`.
  # Any brace in the document — a CSS rule in a <style> block is enough — is
  # read by the Caddyfile parser as the start of a block and aborts the config
  # with "Unexpected next token after '{' on same line", taking the whole web
  # server down with it. Backticks do not protect against this. Serving the
  # file also drops an import-from-derivation: the old form had to build the
  # document during evaluation just to read it back as a string.
  #
  # `root` needs a directory, and `content` is a single file whose parent is
  # the store root, so it gets a directory of its own here.
  privacyPolicyDir = pkgs.runCommand "zitadel-privacy-policy" { } ''
    mkdir -p $out
    cp ${cfg.privacyPolicy.content} $out/privacy-policy.html
  '';

  userPasswordServices = lib.mapAttrsToList (
    username: _: config.foundrix.services.secrets."zitadel-user-${username}-password".service
  ) cfg.users;

  desiredState = {
    apiUrl = "http://${cfg.webDomain}:${toString cfg.port}";
    inherit patPath;
    adminOrg = cfg.adminOrg;
    adminUsername = cfg.admin.username;
    orgDomains = builtins.attrNames cfg.orgDomains;
    users = lib.mapAttrsToList (username: user: {
      inherit username;
      inherit (user) displayName;
      passwordPath = config.foundrix.services.secrets."zitadel-user-${username}-password".path;
    }) cfg.users;
    privacyPolicyLink = if cfg.privacyPolicy.enable then cfg.privacyPolicy.link else null;
    instance = {
      passwordComplexity =
        if cfg.instance.passwordComplexity != null then
          serializePasswordComplexity cfg.instance.passwordComplexity
        else
          null;
      branding = if cfg.instance.branding != null then serializeBranding cfg.instance.branding else null;
      languages =
        let
          l = cfg.instance.languages;
        in
        if l.default != null || l.allowed != null then
          {
            inherit (l) default allowed;
          }
        else
          null;
      oidcSettings =
        if cfg.instance.oidcSettings != null then
          let
            o = cfg.instance.oidcSettings;
          in
          {
            accessTokenLifetimeSeconds = o.accessTokenLifetimeHours * 3600;
            idTokenLifetimeSeconds = o.idTokenLifetimeHours * 3600;
            refreshTokenExpirationSeconds = o.refreshTokenLifetimeDays * 86400;
            refreshTokenIdleExpirationSeconds = o.refreshTokenIdleLifetimeDays * 86400;
          }
        else
          null;
      secretGenerators =
        if cfg.instance.secretGenerators != null then
          lib.mapAttrs (_: serializeSecretGenerator) cfg.instance.secretGenerators
        else
          null;
    };
    orgs =
      let
        mapped = lib.mapAttrs (domain: org: {
          passwordComplexity =
            if org.passwordComplexity != null then serializePasswordComplexity org.passwordComplexity else null;
          branding = if org.branding != null then serializeBranding org.branding else null;
          identityProviders = map serializeIdentityProvider (identityProviderEntriesOf domain org);
          loginPolicy = serializeOrgLoginPolicy org;
        }) cfg.orgDomains;
      in
      if mapped == { } then null else mapped;
    policies = {
      domainPolicy = {
        inherit (cfg.policies.domainPolicy) userLoginMustBeDomain validateOrgDomains;
      };
      loginPolicy = {
        inherit (cfg.policies.loginPolicy) allowRegister allowExternalIdp allowDomainDiscovery;
        inherit (mfaFlags) forceMfa forceMfaLocalOnly;
        mfaInitSkipLifetime = serializeMfaInitSkipLifetime cfg.policies.loginPolicy.mfaInitSkipLifetimeHours;
      };
      inherit (cfg.policies) disallowPublicOrgRegistration enableImpersonation;
    };
    adminIamRoles = cfg.admin.iamRoles;
    projects = lib.mapAttrs (_: project: {
      apps = lib.mapAttrs (_: app: {
        inherit (app)
          type
          redirectUris
          postLogoutRedirectUris
          outputPath
          accessTokenType
          grantTypes
          ;
        consumer =
          if app.consumer != null then
            {
              inherit (app.consumer)
                clientIdVar
                user
                clientIdEnvPath
                clientSecretPath
                ;
            }
          else
            null;
      }) project.apps;
      samlApps = lib.mapAttrs (_: app: {
        inherit (app) metadataUrl;
      }) project.samlApps;
      roles = lib.mapAttrs (_: role: {
        inherit (role) displayName;
      }) project.roles;
      inherit (project) userGrants;
    }) cfg.projects;
    actions = lib.mapAttrs (_: action: {
      inherit (action)
        script
        triggers
        timeout
        allowedToFail
        ;
    }) cfg.actions;
  };

  desiredStateFile = (pkgs.formats.json { }).generate "zitadel-desired-state.json" desiredState;

  configureScript = ./zitadel-configure.ts;
in
{
  imports = [
    foundrixModules.services.database
    foundrixModules.services.secrets
    foundrixModules.services.operator-secrets
    foundrixModules.services.nftables-dns
  ];

  options = namespaced __curPos {
    enable = lib.mkEnableOption "Zitadel identity provider with automated first-time setup";

    webDomain = lib.mkOption {
      type = lib.types.str;
      description = "External SSO/web domain (e.g. sso.example.com)";
      example = "sso.example.com";
    };

    adminOrg = lib.mkOption {
      type = lib.types.str;
      description = "Organization domain that serves as the bootstrap/admin org. Must be a key in orgDomains.";
      example = "example.com";
    };

    orgDomains = lib.mkOption {
      type = lib.types.attrsOf orgSettingsType;
      default = { };
      description = "Organization domains and their settings. Each key is a domain (e.g. example.com). All domains are peers.";
    };

    port = lib.mkOption {
      type = lib.types.port;
      default = 8080;
      description = "Internal HTTP port Zitadel listens on";
    };

    externalPort = lib.mkOption {
      type = lib.types.port;
      default = 443;
      description = "External-facing port (typically 443 behind a reverse proxy)";
    };

    externalSecure = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = "Whether the external endpoint uses TLS";
    };

    instanceName = lib.mkOption {
      type = lib.types.str;
      description = "Zitadel instance display name";
      example = "My Organization";
    };

    orgName = lib.mkOption {
      type = lib.types.str;
      default = cfg.adminOrg;
      defaultText = "Same as adminOrg";
      description = ''
        Name of the bootstrap organization.

        Named after its domain, like every other org: the configure script
        creates additional orgs as `createOrg(domain)`, so defaulting this to
        the instance name would leave the first org labelled on a different
        principle from its siblings.

        Only read when the instance is first created — Zitadel's FirstInstance
        step runs against an empty database — so changing it renames nothing
        on an existing deployment.
      '';
    };

    admin = {
      username = lib.mkOption {
        type = lib.types.str;
        default = "admin";
        description = "Admin user login name";
      };

      firstName = lib.mkOption {
        type = lib.types.str;
        default = "Admin";
        description = "Admin user first name";
      };

      lastName = lib.mkOption {
        type = lib.types.str;
        default = cfg.instanceName;
        defaultText = "Same as instanceName";
        description = "Admin user last name";
      };

      email = lib.mkOption {
        type = lib.types.str;
        default = "${cfg.admin.username}@${cfg.adminOrg}";
        defaultText = "<username>@<adminOrg>";
        description = "Admin user email address";
      };

      iamRoles = lib.mkOption {
        type = lib.types.listOf lib.types.str;
        default = [ ];
        description = ''
          Instance-level manager roles to ensure on the admin user, beyond the
          IAM_OWNER it receives at first-instance setup.

          Additive only: the configure script unions these with whatever roles
          the account already holds. Zitadel's update call replaces the entire
          role list, so writing these alone would strip IAM_OWNER and lock the
          operator out of the console.
        '';
        example = [ "IAM_END_USER_IMPERSONATOR" ];
      };
    };

    users = lib.mkOption {
      type = lib.types.attrsOf (
        lib.types.submodule (
          { name, ... }:
          {
            options.displayName = lib.mkOption {
              type = lib.types.str;
              default = name;
              defaultText = "the attribute name";
              description = "Display name shown for this user";
            };
          }
        )
      );
      default = { };
      description = ''
        Human users to create in the admin organization, keyed by login name.

        For accounts a deployment needs to exist in its own right rather than
        because a person asked for one — a catch-all sink, for instance.
        People get created by an operator, not declared here.

        Each gets a generated password under /var/credentials, since an
        account nobody can sign into is not much of an account. Created only
        if absent: an existing user of the same name is left alone, password
        included.
      '';
      example = {
        void = {
          displayName = "Catch-all";
        };
      };
    };

    machineUser = {
      username = lib.mkOption {
        type = lib.types.str;
        default = "nix-configurator";
        description = "Machine user for the setup PAT";
      };

      displayName = lib.mkOption {
        type = lib.types.str;
        default = "NixOS Configurator";
        description = "Machine user display name";
      };
    };

    policies = {
      domainPolicy = {
        userLoginMustBeDomain = lib.mkOption {
          type = lib.types.bool;
          default = builtins.length (builtins.attrNames cfg.orgDomains) > 1;
          defaultText = "true if more than one org is defined, false otherwise";
          description = "Add organization domain as suffix to login names. Useful with multiple orgs to ensure uniqueness.";
        };
        validateOrgDomains = lib.mkOption {
          type = lib.types.bool;
          default = false;
          description = "Require DNS validation of org domains";
        };
      };
      loginPolicy = {
        allowExternalIdp = lib.mkOption {
          type = lib.types.bool;
          default = false;
          description = "Allow login with external identity providers";
        };
      }
      // loginSwitchOptions {
        allowRegister = false;
        forceMfa = "off";
        allowDomainDiscovery = true;
        mfaInitSkipLifetimeHours = null;
      };
      disallowPublicOrgRegistration = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Disallow public organization registration";
      };

      enableImpersonation = lib.mkOption {
        type = lib.types.bool;
        default = false;
        description = ''
          Permit token exchange to issue a token for another user. Off by
          default: it lets a suitably privileged account act as any end user,
          so it should be turned on only where something concrete needs it.

          Necessary but not sufficient — the acting user also needs an
          `*_IMPERSONATOR` role (see {option}`admin.iamRoles`) and the client
          needs the `token-exchange` grant.
        '';
      };
    };

    instance = {
      passwordComplexity =
        nullableOption passwordComplexityType null
          "Instance-wide default password complexity policy. Null leaves the Zitadel default.";

      branding =
        nullableOption brandingType null
          "Instance-wide default login UI branding. Null leaves the Zitadel default.";

      languages = {
        default = lib.mkOption {
          type = lib.types.nullOr lib.types.str;
          default = null;
          description = "Default language code (e.g. 'en'). Null leaves the Zitadel default.";
          example = "en";
        };
        allowed = lib.mkOption {
          type = lib.types.nullOr (lib.types.listOf lib.types.str);
          default = null;
          description = "Restrict allowed languages. Null means all languages are allowed.";
          example = [
            "en"
            "de"
          ];
        };
      };

      oidcSettings = nullableOption (lib.types.submodule {
        options = {
          accessTokenLifetimeHours = lib.mkOption {
            type = lib.types.int;
            default = 12;
            description = "Access token maximum lifetime in hours";
          };
          idTokenLifetimeHours = lib.mkOption {
            type = lib.types.int;
            default = 12;
            description = "ID token maximum lifetime in hours";
          };
          refreshTokenLifetimeDays = lib.mkOption {
            type = lib.types.int;
            default = 90;
            description = "Refresh token maximum lifetime in days";
          };
          refreshTokenIdleLifetimeDays = lib.mkOption {
            type = lib.types.int;
            default = 30;
            description = "Idle refresh token maximum lifetime in days";
          };
        };
      }) null "Instance-wide OIDC token lifetime settings. Null leaves the Zitadel defaults.";

      secretGenerators =
        nullableOption (lib.types.attrsOf secretGeneratorType) null
          "Per-type secret/code generator settings (e.g. verification codes). Null leaves the Zitadel defaults.";
    };

    projects = lib.mkOption {
      type = lib.types.attrsOf projectType;
      default = { };
      description = "Zitadel projects with OIDC and SAML apps, roles, and user grants";
    };

    actions = lib.mkOption {
      type = lib.types.attrsOf actionType;
      default = { };
      description = ''
        Zitadel Actions (v1) — inline JavaScript snippets that run on
        specific flows/triggers (e.g., complement token to add custom claims).
        Attribute names become both the action name and the JS function name.
      '';
    };

    database = {
      name = lib.mkOption {
        type = lib.types.str;
        default = "zitadel";
        description = "PostgreSQL database name";
      };
    };

    caddy = {
      enable = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Configure a Caddy virtual host for the SSO domain";
      };

      extraConfig = lib.mkOption {
        type = lib.types.lines;
        default = "";
        description = "Extra Caddyfile directives prepended to the virtual host (e.g. custom TLS block)";
      };
    };

    privacyPolicy = {
      enable = lib.mkEnableOption "serving a privacy policy page and setting its link in Zitadel";

      content = lib.mkOption {
        type = lib.types.package;
        description = ''
          The privacy policy to serve: a derivation producing a single HTML
          file, supplied by the consumer.

          Deliberately not templated here. foundrix is infrastructure, and who
          the controller is, where they can be written to, and which authority
          is competent are facts about an operator, not about a service — a
          module that renders them ends up owning legal text it cannot keep
          correct for anyone. Consumers write their own document and pass it in.
        '';
      };

      link = lib.mkOption {
        type = lib.types.str;
        default = "https://${cfg.webDomain}/privacy-policy";
        defaultText = "https://<webDomain>/privacy-policy";
        description = "URL set as Zitadel's 'Link to Privacy Policy'";
      };
    };

    configureService = lib.mkOption {
      type = lib.types.str;
      readOnly = true;
      default = "zitadel-configure.service";
      description = "Systemd unit that completes once Zitadel is fully configured";
    };

    readyService = lib.mkOption {
      type = lib.types.str;
      readOnly = true;
      default = "zitadel-ready.service";
      description = "Systemd unit that completes once Zitadel's health check passes";
    };

    patPath = lib.mkOption {
      type = lib.types.str;
      readOnly = true;
      default = patPath;
      description = "Path to the machine user's personal access token";
    };
  };

  config = lib.mkIf cfg.enable (
    lib.mkMerge [
      {
        assertions =
          map (c: {
            assertion = c.app.type == "confidential";
            message = "${consumerAppOption c} is set, which requires the app type to be \"confidential\".";
          }) consumerApps
          ++ map (c: {
            assertion = c.app.consumer.user != "";
            message = "${consumerAppOption c}.user must name the system account the consumer service runs as.";
          }) consumerApps
          ++ map (c: {
            assertion = builtins.match "[A-Za-z0-9][A-Za-z0-9._-]*" c.appName != null;
            message = "${consumerAppOption c} is set, so the app name ${builtins.toJSON c.appName} names a file in ${consumerCredentialsDir} and must start with a letter or digit and contain only letters, digits, \".\", \"_\" and \"-\".";
          }) consumerApps
          ++ [
            {
              assertion = duplicateConsumerAppNames == [ ];
              message = "foundrix.services.zitadel: apps with a consumer write their credentials to ${consumerCredentialsDir}/<app name>, so their names must be unique across projects. Duplicated: ${lib.concatStringsSep ", " duplicateConsumerAppNames}.";
            }
          ]
          ++ lib.mapAttrsToList (domain: org: {
            assertion =
              org.loginPolicy == null || org.loginPolicy.allowUsernamePassword || org.identityProviders != { };
            message = "foundrix.services.zitadel.orgDomains.${domain}.loginPolicy.allowUsernamePassword is false, which requires at least one entry in foundrix.services.zitadel.orgDomains.${domain}.identityProviders; otherwise nobody can sign in to this organization.";
          }) cfg.orgDomains
          ++ map (entry: {
            assertion = builtins.match "[A-Za-z0-9][A-Za-z0-9_-]*" entry.name != null;
            message = "${identityProviderOption entry}: the provider name must start with a letter or digit and contain only letters, digits, \"_\" and \"-\".";
          }) identityProviderEntries
          ++ lib.concatMap (entry: entry.providerKind.assertions entry) identityProviderEntries
          ++ [
            {
              assertion = duplicateIdentityProviderKeys == [ ];
              message = "foundrix.services.zitadel: identity provider credentials are named after the organization domain and provider name with every character outside [A-Za-z0-9_-] replaced by \"-\", so these must be unique across organizations. Duplicated: ${lib.concatStringsSep ", " duplicateIdentityProviderKeys}.";
            }
          ];

        foundrix.services.operator-secrets.secrets = lib.listToAttrs (
          map (
            entry:
            lib.nameValuePair entry.secretName {
              description = "Identity provider ${entry.name} for organization ${entry.domain} (register callback URI https://${cfg.webDomain}/ui/login/login/externalidp/callback)";
              fields = lib.listToAttrs (
                map (
                  credential: lib.nameValuePair credential.field { inherit (credential) description sensitive; }
                ) entry.providerKind.credentials
              );
              validateCommand = null;
            }
          ) identityProviderEntries
        );

        foundrix.services.nftables-dns.allowedConnections = map (host: {
          inherit host;
          ports = [ 443 ];
        }) identityProviderEgressHosts;

        foundrix.services.database.databases.${cfg.database.name} = {
          user = cfg.database.name;
          adminPrivileges = true;
        };

        foundrix.services.secrets = {
          zitadel-master-key = {
            persistent = true;
            length = 32;
            binary = true;
          };
          zitadel-admin-password = {
            persistent = true;
            length = 24;
            symbols = true;
          };
        }
        // lib.mapAttrs' (
          username: _:
          lib.nameValuePair "zitadel-user-${username}-password" {
            persistent = true;
            length = 24;
            symbols = true;
          }
        ) cfg.users;

        services.zitadel = {
          enable = true;
          # Since NixOS 26.11, the upstream module launches Zitadel via lib.getExe,
          # which warns because pkgs.zitadel does not declare meta.mainProgram.
          # Updating meta directly on the derivation attrset keeps the binary
          # cache drvPath intact instead of triggering a local rebuild via overrideAttrs.
          package = lib.mkDefault (
            pkgs.zitadel
            // {
              meta = pkgs.zitadel.meta // {
                mainProgram = "zitadel";
              };
            }
          );
          tlsMode = "external";
          masterKeyFile = "/run/credentials/zitadel.service/master-key";
          settings = {
            Port = cfg.port;
            ExternalDomain = cfg.webDomain;
            ExternalPort = cfg.externalPort;
            ExternalSecure = cfg.externalSecure;
            Machine.Identification.Hostname.Enabled = true;
            Machine.Identification.Webhook.Enabled = false;
            ServicePing.Enabled = false;
            DefaultInstance.DomainPolicy.ValidateOrgDomains = cfg.policies.domainPolicy.validateOrgDomains;
            DefaultInstance.DomainPolicy.UserLoginMustBeDomain =
              cfg.policies.domainPolicy.userLoginMustBeDomain;
            DefaultInstance.LoginPolicy.AllowRegister = cfg.policies.loginPolicy.allowRegister;
            DefaultInstance.LoginPolicy.AllowExternalIdp = cfg.policies.loginPolicy.allowExternalIdp;
            DefaultInstance.LoginPolicy.ForceMFA = mfaFlags.forceMfa;
            DefaultInstance.LoginPolicy.ForceMFALocalOnly = mfaFlags.forceMfaLocalOnly;
            DefaultInstance.LoginPolicy.AllowDomainDiscovery = cfg.policies.loginPolicy.allowDomainDiscovery;
            DefaultInstance.LoginPolicy.MfaInitSkipLifetime = lib.mkIf (
              cfg.policies.loginPolicy.mfaInitSkipLifetimeHours != null
            ) "${toString cfg.policies.loginPolicy.mfaInitSkipLifetimeHours}h";
            Database.postgres = {
              Host = "/run/postgresql";
              Port = 5432;
              Database = cfg.database.name;
              User.Username = cfg.database.name;
              User.SSL.Mode = "disable";
              Admin.Username = cfg.database.name;
              Admin.SSL.Mode = "disable";
              MaxOpenConns = 25;
              MaxIdleConns = 10;
              MaxConnLifetime = "1h";
              MaxConnIdleTime = "5m";
            };
          };
          extraSettingsPaths = [ "/run/zitadel/db-config.yaml" ];
          steps.FirstInstance = {
            InstanceName = cfg.instanceName;
            PatPath = patPath;
            Org = {
              Name = cfg.orgName;
              Human = {
                UserName = cfg.admin.username;
                FirstName = cfg.admin.firstName;
                LastName = cfg.admin.lastName;
                Email.Address = cfg.admin.email;
                Email.Verified = true;
              };
              Machine = {
                Machine = {
                  Username = cfg.machineUser.username;
                  Name = cfg.machineUser.displayName;
                };
                Pat.ExpirationDate = "2099-01-01T00:00:00Z";
              };
            };
          };
          extraStepsPaths = [ "/run/zitadel/admin-password.yaml" ];
        };

        systemd.services.zitadel-db-config = {
          description = "Generate Zitadel runtime config from ephemeral secrets";
          requires = config.foundrix.services.database.prerequisiteUnits ++ [
            config.foundrix.services.secrets.zitadel-admin-password.service
          ];
          after = config.foundrix.services.database.prerequisiteUnits ++ [
            config.foundrix.services.secrets.zitadel-admin-password.service
          ];
          before = [ "zitadel.service" ];
          requiredBy = [ "zitadel.service" ];

          serviceConfig = {
            Type = "oneshot";
            RemainAfterExit = true;
            RuntimeDirectory = "zitadel";
            RuntimeDirectoryMode = "0750";
            User = "zitadel";
            LoadCredential = [
              "admin-password:${config.foundrix.services.secrets.zitadel-admin-password.path}"
            ];

            ExecStart = pkgs.writeScript "generate-zitadel-runtime-config" ''
              #!${lib.getExe python3}
              import json, os
              from pathlib import Path

              db_password = Path("${dbPasswordSecret.path}").read_text()
              Path("/run/zitadel/db-config.yaml").write_text(json.dumps({
                  "Database": {"postgres": {
                      "User": {"Password": db_password},
                      "Admin": {"Password": db_password},
                  }}
              }))

              cred_dir = os.environ.get("CREDENTIALS_DIRECTORY", "")
              admin_password = Path(f"{cred_dir}/admin-password").read_text()
              Path("/run/zitadel/admin-password.yaml").write_text(json.dumps({
                  "FirstInstance": {"Org": {"Human": {"Password": admin_password}}}
              }))
            '';
          };
        };

        systemd.services.zitadel-ready = {
          description = "Wait for Zitadel to be ready";
          requires = [ "zitadel.service" ];
          after = [ "zitadel.service" ];
          requiredBy = [ "zitadel-configure.service" ];
          before = [ "zitadel-configure.service" ];

          serviceConfig = {
            Type = "oneshot";
            RemainAfterExit = true;
            TimeoutStartSec = "infinity";

            ExecStart = pkgs.writeScript "zitadel-ready" ''
              #!${lib.getExe python3}
              import time, urllib.request, sys

              url = "http://localhost:${toString cfg.port}/debug/healthz"
              while True:
                  try:
                      with urllib.request.urlopen(url, timeout=2) as resp:
                          if resp.status == 200:
                              print("Zitadel is ready")
                              sys.exit(0)
                  except Exception:
                      pass
                  time.sleep(1)
            '';
          };
        };

        systemd.services.zitadel-configure = {
          description = "Apply declarative Zitadel configuration";
          # Each declared user's password is generated before it can be set on the
          # account being created.
          requires = [ "zitadel-ready.service" ] ++ userPasswordServices;
          after = [
            "zitadel-ready.service"
          ]
          ++ userPasswordServices
          ++ lib.optional hasConsumerApps "nss-user-lookup.target"
          ++ lib.optional hasIdentityProviders config.foundrix.services.operator-secrets.service;
          wants =
            lib.optional hasConsumerApps "nss-user-lookup.target"
            ++ lib.optional hasIdentityProviders config.foundrix.services.operator-secrets.service;
          wantedBy = [ "multi-user.target" ];

          serviceConfig = {
            Type = "oneshot";
            RemainAfterExit = true;
            TimeoutStartSec = "infinity";
            LoadCredential = lib.concatMap (
              entry:
              map (
                credential:
                "${identityProviderCredentialName entry credential}:${
                  (identityProviderSecret entry).fields.${credential.field}.path
                }"
              ) entry.providerKind.credentials
            ) identityProviderEntries;
            ExecStart = "${lib.getExe pkgs.deno} run --allow-read --allow-net --allow-write=${lib.concatStringsSep "," configureWritablePaths} ${configureScript} configure ${desiredStateFile}";
          };
        };

        systemd.tmpfiles.settings.zitadel-clients = lib.mkIf hasConsumerApps {
          ${consumerCredentialsDir}.d = {
            mode = "0755";
            user = "root";
            group = "root";
          };
        };

        # Zitadel reads the metadata of a SAML app from the service provider on
        # another host, so a provider that is down fails this unit only.
        # zitadel-configure and the units that require it still run.
        systemd.services.zitadel-saml-apps = lib.mkIf hasSamlApps {
          description = "Apply declarative Zitadel SAML apps";
          requires = [ cfg.configureService ];
          after = [ cfg.configureService ];
          wantedBy = [ "multi-user.target" ];

          unitConfig.StartLimitIntervalSec = 0;

          serviceConfig = {
            Type = "oneshot";
            RemainAfterExit = true;
            Restart = "on-failure";
            RestartSec = "10s";
            ExecStart = "${lib.getExe pkgs.deno} run --allow-read --allow-net ${configureScript} saml-apps ${desiredStateFile}";
          };
        };

        systemd.services.zitadel = {
          requires = config.foundrix.services.database.prerequisiteUnits ++ [
            "zitadel-db-config.service"
            config.foundrix.services.secrets.zitadel-master-key.service
          ];
          after = config.foundrix.services.database.prerequisiteUnits ++ [
            "zitadel-db-config.service"
            config.foundrix.services.secrets.zitadel-master-key.service
          ];
          serviceConfig = {
            BindReadOnlyPaths = [ "/run/postgresql" ];
            StateDirectory = "zitadel";
            LoadCredential = [
              "master-key:${config.foundrix.services.secrets.zitadel-master-key.path}"
            ];
          };
        };

        services.caddy.virtualHosts.${cfg.webDomain} = lib.mkIf cfg.caddy.enable {
          logFormat = lib.mkForce ''
            level INFO
            output stdout
            format json
          '';
          extraConfig = ''
            ${cfg.caddy.extraConfig}
            header {
              defer
              -Server
              -Via
            }

            header {
              Strict-Transport-Security "max-age=31536000"
              X-Content-Type-Options nosniff
            }

            ${lib.optionalString cfg.privacyPolicy.enable ''
              handle /privacy-policy {
                root * ${privacyPolicyDir}
                rewrite * /privacy-policy.html
                file_server
              }
            ''}

            reverse_proxy localhost:${toString cfg.port}
          '';
        };
      }
      { systemd.services = lib.mkMerge (map wireConsumerService consumerApps); }
    ]
  );
}
