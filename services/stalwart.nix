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

  zitadelCfg = config.foundrix.services.zitadel;
  zitadelProject = zitadelCfg.projects.${cfg.zitadel.projectName};

  adminPasswordPath = config.foundrix.services.secrets.stalwart-admin-password.path;
  cookieSecretPath = config.foundrix.services.secrets.oauth2-proxy-cookie-secret.path;
  oauth2ProxyCredsPath = zitadelProject.apps.${cfg.zitadel.adminAppName}.outputPath;
  selfServiceClientIdPath = zitadelProject.apps.${cfg.zitadel.selfServiceAppName}.outputPath;
  authEnvFile = "/run/stalwart-auth/oauth2-proxy.env";

  selfServiceDir = ./stalwart-self-service;

  # One host answers for every mail hostname, so the first is the canonical
  # one: it carries the web UI, the OIDC redirect URIs and the CORS origin,
  # and the rest redirect to it. Every hostname still gets a certificate,
  # because each is a valid MX target.
  primaryDomain = builtins.head cfg.domains;
  secondaryDomains = builtins.tail cfg.domains;

  # Reporting and ARC seal live on the first address domain.
  primaryOrgDomain = builtins.head cfg.orgDomains;

  # Every domain mail is addressed to, whether or not it has accounts behind
  # it. The published surface is identical — a domain that receives mail
  # advertises its policy and discovery records like any other — so only the
  # account-provisioning side distinguishes them.
  allAddressDomains = cfg.orgDomains ++ cfg.extraDomains;

  desiredState = builtins.toJSON {
    stalwartUrl = "http://127.0.0.1:${toString cfg.httpPort}";
    inherit adminPasswordPath;
    domains = cfg.orgDomains;
    # Registered and DKIM-signed like the others, but deliberately kept out of
    # the admin account's alias list: where their mail lands is runtime data.
    extraDomains = cfg.extraDomains;
    catchAllUser = cfg.catchAllUser;
    adminUsername = zitadelCfg.admin.username;
    publicUrl = "'https://${primaryDomain}'";
  };

  # One directory rather than two file references: the self-service API
  # imports StalwartClient from the configure script, and a relative import
  # only resolves when both files share a store path.
  tsScripts = pkgs.runCommand "stalwart-scripts" { } ''
    install -D -m 444 ${./stalwart-configure.ts} $out/stalwart-configure.ts
    install -D -m 444 ${./stalwart-self-service-api.ts} $out/stalwart-self-service-api.ts
  '';
  configureScript = "${tsScripts}/stalwart-configure.ts";

  selfServiceApiSpec = pkgs.writeText "stalwart-self-service-api.json" (
    builtins.toJSON {
      stalwartUrl = "http://127.0.0.1:${toString cfg.httpPort}";
      issuer = "https://${cfg.ssoDomain}";
      adminRole = cfg.zitadel.adminRoleKey;
      addressDomains = allAddressDomains;
      port = cfg.selfService.apiPort;
    }
  );
in
{
  imports = [
    foundrixModules.services.zitadel
    foundrixModules.services.secrets
  ];

  options = namespaced __curPos {
    enable = lib.mkEnableOption "Stalwart mail server with automated first-time setup";

    domains = lib.mkOption {
      type = lib.types.nonEmptyListOf lib.types.str;
      description = ''
        Mail server hostnames, canonical one first. These carry TLS
        certificates, the admin UI, JMAP and autoconfig, and are the
        hostnames an MX record points at. They are NOT the domains mail is
        addressed to — see {option}`orgDomains` for those.

        Every hostname after the first serves the ACME challenge and the
        protocol endpoints, then redirects to the canonical one.
      '';
      example = [
        "mail.example.com"
        "mail.example.org"
      ];
    };

    orgDomains = lib.mkOption {
      type = lib.types.nonEmptyListOf lib.types.str;
      # The admin org leads, because the FIRST entry is the reporting domain
      # and that should follow the deployment's primary identity. Taking
      # `attrNames` alone would order them alphabetically, so which domain
      # signs the ARC seal and receives DMARC reports would be decided by
      # spelling — and would silently change when an unrelated org is added.
      default = [
        zitadelCfg.adminOrg
      ]
      ++ lib.subtractLists [ zitadelCfg.adminOrg ] (builtins.attrNames zitadelCfg.orgDomains);
      defaultText = "foundrix.services.zitadel.adminOrg first, then the remaining orgDomains";
      description = ''
        Domains mail is addressed to — the part after the @ in a mailbox.
        Each becomes a Stalwart principal domain with its own DKIM keypairs
        and admin/postmaster/webmaster/catch-all aliases, and each gets
        `mta-sts.`, `autoconfig.` and `autodiscover.` virtual hosts.

        Defaults to the Zitadel organization domains, because Stalwart
        authenticates against Zitadel's userinfo `email` claim: an address
        domain with no Zitadel org has no users, and a Zitadel org with no
        address domain has users whose mail cannot be delivered.

        The first is the reporting domain (DMARC/TLS reports, ARC seal).
      '';
      example = [
        "example.com"
        "example.org"
      ];
    };

    extraDomains = lib.mkOption {
      type = lib.types.listOf lib.types.str;
      default = [ ];
      description = ''
        Further domains this server accepts mail for, beyond
        {option}`orgDomains`. Each is registered as a Stalwart domain and gets
        its own DKIM keypairs, so mail addressed to it is accepted and mail
        claiming to come from it can be signed.

        Where that mail then goes is NOT configured here: routing an address
        or a whole domain at a mailbox is runtime data, edited in the Stalwart
        admin interface like the mailboxes themselves. This option only makes
        the deployment ready to receive — the domain registered, DKIM keys
        generated, and the published surface complete.

        That surface is identical to {option}`orgDomains`: the same
        `mta-sts.`, `autoconfig.` and `autodiscover.` virtual hosts, and the
        same DNS records. A domain that receives mail should look like one,
        whether or not accounts happen to live behind it. The only difference
        is that no Zitadel organization backs these, so the admin account gets
        no automatic aliases at them.
      '';
      example = [ "accounts.example.com" ];
    };

    ssoDomain = lib.mkOption {
      type = lib.types.str;
      default = zitadelCfg.webDomain;
      defaultText = "foundrix.services.zitadel.webDomain";
      description = "SSO domain for OIDC authentication";
    };

    webmailDomain = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      description = "Webmail domain for CORS headers (e.g. webmail.example.com)";
    };

    package = lib.mkPackageOption pkgs "stalwart" {
      default = if lib.versionAtLeast lib.version "26.10" then "stalwart_0_15" else "stalwart";
    };

    httpPort = lib.mkOption {
      type = lib.types.port;
      default = 8443;
      description = "Internal HTTP port for admin UI, JMAP, and autoconfig";
    };

    acme = {
      enable = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Enable Stalwart's built-in ACME for SMTP TLS certificates";
      };

      directory = lib.mkOption {
        type = lib.types.str;
        default = "https://acme.zerossl.com/v2/DV90";
        description = "ACME directory URL";
      };

      contactEmail = lib.mkOption {
        type = lib.types.str;
        default = "admin@${primaryOrgDomain}";
        defaultText = "admin@<first orgDomains entry>";
        description = "Contact email for ACME certificate requests";
      };

      eabCredentialsFile = lib.mkOption {
        type = lib.types.nullOr lib.types.path;
        default = null;
        description = ''
          Path to EAB credentials file containing:
            EAB_KID=your-key-id
            EAB_HMAC_KEY=your-hmac-key
        '';
      };
    };

    zitadel = {
      projectName = lib.mkOption {
        type = lib.types.str;
        default = "Mail";
        description = "Zitadel project name for mail-related OIDC apps";
      };

      adminAppName = lib.mkOption {
        type = lib.types.str;
        default = "stalwart-admin";
        description = "Name of the confidential OIDC app for admin authentication";
      };

      selfServiceAppName = lib.mkOption {
        type = lib.types.str;
        default = "mail-self-service";
        description = "Name of the public OIDC app for the self-service page";
      };

      adminRoleKey = lib.mkOption {
        type = lib.types.str;
        default = "mail-admin";
        description = "Zitadel project role key that grants Stalwart admin access";
      };
    };

    catchAllUser = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = "void";
      description = ''
        Local part of the account that receives mail addressed to a name that
        does not exist, for each domain in {option}`orgDomains`.

        A domain needs a sink by construction, so which account that is counts
        as structure rather than routing. It is created as an ordinary
        individual with no password: it never signs in, it only receives.

        Kept apart from the admin account deliberately. Unaddressed mail is
        mostly junk, and mixing it into the mailbox that receives
        `postmaster@` and `abuse@` — the addresses providers and reporting
        systems use to tell you something is wrong — is how those go unread.

        Set to null to leave the catch-all on the admin account instead.

        {option}`extraDomains` are untouched: they hold no accounts, and
        where their mail lands is configured in the admin interface.
      '';
    };

    caddy = {
      enable = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Configure Caddy virtual hosts for the mail domain";
      };

      extraTlsConfig = lib.mkOption {
        type = lib.types.lines;
        default = "";
        description = "Extra TLS configuration prepended to Caddy virtual hosts (e.g. custom CA)";
      };
    };

    selfService = {
      enable = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = "Enable the app-password self-service page";
      };

      adminProvisioning = lib.mkEnableOption ''
        provisioning other people's mailboxes from the self-service page.

        Holders of the admin role get a user picker and can mint app passwords
        for an account without it signing in — which matters because Stalwart
        only learns an account exists once it authenticates, so the
        impersonated call is simultaneously the provisioning step.

        This turns on instance-wide impersonation and grants the admin user an
        impersonator role, so it is off by default: it lets that account act
        as any end user
      '';

      apiPort = lib.mkOption {
        type = lib.types.port;
        default = 8981;
        description = ''
          Internal port for the privileged self-service API. It manages
          account addresses on behalf of admins — the admin web UI cannot be
          used for that, because saving a principal there deletes the
          account's app passwords (fixed upstream only in Stalwart 0.16).
        '';
      };
    };

    configureService = lib.mkOption {
      type = lib.types.str;
      readOnly = true;
      default = "stalwart-configure.service";
      description = "Systemd unit that completes once Stalwart is fully configured";
    };
  };

  config = lib.mkIf cfg.enable {

    # ── Zitadel integration ──────────────────────────────────────────────

    foundrix.services.zitadel.projects.${cfg.zitadel.projectName} = {
      apps.${cfg.zitadel.adminAppName} = {
        type = "confidential";
        redirectUris = [ "https://${primaryDomain}/oauth2/callback" ];
      };

      apps.${cfg.zitadel.selfServiceAppName} = lib.mkIf cfg.selfService.enable {
        type = "public";
        # Without the grant listed here Zitadel answers the exchange with
        # `unauthorized_client`. It is one of three things impersonation
        # needs — see selfService.adminProvisioning for the other two.
        grantTypes = [
          "authorization-code"
        ]
        ++ lib.optional cfg.selfService.adminProvisioning "token-exchange";
        redirectUris = [
          "https://${primaryDomain}/"
          "https://${primaryDomain}/self-service"
        ];
        postLogoutRedirectUris = [
          "https://${primaryDomain}/"
          "https://${primaryDomain}/self-service"
        ];
      };

      roles.${cfg.zitadel.adminRoleKey}.displayName = "Mail Administrator";

      userGrants.${zitadelCfg.admin.username} = [ cfg.zitadel.adminRoleKey ];
    };

    # The remaining two prerequisites for impersonation. All three have to
    # hold: the grant on the app (above), the instance permitting
    # impersonation, and an impersonator role on the acting account. Missing
    # any one of them fails at a different layer with a different error, so
    # they are set together rather than left to be rediscovered.
    # A real account, not a Stalwart-local principal: it is a mailbox like any
    # other, so it can be signed into, hold app passwords and be read in a
    # client. Creating it only inside Stalwart would put mail somewhere nobody
    # can open.
    foundrix.services.zitadel.users = lib.mkIf (cfg.catchAllUser != null) {
      ${cfg.catchAllUser}.displayName = "Catch-all";
    };

    foundrix.services.zitadel.policies.enableImpersonation =
      lib.mkIf cfg.selfService.adminProvisioning true;
    foundrix.services.zitadel.admin.iamRoles = lib.mkIf cfg.selfService.adminProvisioning [
      "IAM_END_USER_IMPERSONATOR"
    ];

    # ── Secrets ──────────────────────────────────────────────────────────

    foundrix.services.secrets = {
      stalwart-admin-password = {
        persistent = true;
        length = 24;
        symbols = true;
      };
      oauth2-proxy-cookie-secret = {
        persistent = true;
        length = 32;
        binary = true;
      };
    };

    # ── Stalwart mail service ────────────────────────────────────────────

    services.stalwart = {
      enable = true;
      package = cfg.package;

      credentials = {
        admin-password = adminPasswordPath;
      };

      settings =
        lib.recursiveUpdate
          {
            server.hostname = primaryDomain;

            server.listener.smtp = {
              bind = [ "[::]:25" ];
              protocol = "smtp";
            };
            server.listener.http = {
              bind = [ "127.0.0.1:${toString cfg.httpPort}" ];
              protocol = "http";
            };

            directory.zitadel = {
              type = "oidc";
              store = "db";
              endpoint.url = "https://${cfg.ssoDomain}/oidc/v1/userinfo";
              endpoint.method = "userinfo";
              # The mailbox address is the login name, not Zitadel's email
              # field: that field is contact information an operator types by
              # hand and may be anything at all, including an address at a
              # domain this server does not own. A login name always carries
              # the org domain where Zitadel is set to suffix it, so it IS the
              # address — and machine users have one while carrying no email
              # claim at all, which is why mapping the email field excluded
              # them entirely.
              #
              # `fields.email` is required, not optional: omitting it fails the
              # directory's parse ("Missing property"), so `zitadel` ceases to
              # exist, `storage.directory` resolves to nothing, and every
              # authentication is rejected.
              fields.email = "preferred_username";
              fields.username = "preferred_username";
              fields.full-name = "name";
            };
            storage.directory = "zitadel";

            authentication.fallback-admin = {
              user = "admin";
              secret = "%{file:/run/credentials/stalwart.service/admin-password}%";
            };

            session.rcpt.catch-all = true;
            session.rcpt.sub-addressing = true;
            server.listener.submissions = {
              bind = [ "[::]:465" ];
              protocol = "smtp";
              tls.implicit = true;
            };
            server.listener.imaptls = {
              bind = [ "[::]:993" ];
              protocol = "imap";
              tls.implicit = true;
            };
          }
          (
            lib.optionalAttrs cfg.acme.enable {
              acme.default-acme = {
                directory = cfg.acme.directory;
                contact = [ "mailto:${cfg.acme.contactEmail}" ];
                # Every mail hostname, not just the canonical one: a secondary
                # hostname used as an MX target still has to present a valid
                # certificate on 25/465/993.
                domains = cfg.domains;
                challenge = "http-01";
                "eab.kid" = "%{env:EAB_KID}%";
                "eab.hmac-key" = "%{env:EAB_HMAC_KEY}%";
                default = true;
              };
            }
          );
    };

    # The tmpfiles rule below, and the fallback-admin credential path above,
    # name the post-26.05 identifier. On an older `stateVersion` nixpkgs keeps
    # calling the user, group and state directory `stalwart-mail`, and both
    # would then point at something that does not exist — a chown of the wrong
    # directory and an admin password Stalwart cannot read. Fail eval instead:
    # a host that predates the rename needs a state migration, not a silently
    # different config.
    assertions = [
      {
        assertion = !lib.versionOlder config.services.stalwart.stateVersion "26.05";
        message = ''
          foundrix.services.stalwart requires services.stalwart.stateVersion
          to be "26.05" or newer (it is "${config.services.stalwart.stateVersion}").
          Set it to "26.05" on a host with no existing mail state. A host that
          already stores mail under /var/lib/stalwart-mail must move that
          state before raising it.
        '';
      }
    ];

    systemd.tmpfiles.settings."stalwart-state" = {
      "/var/lib/stalwart".Z = {
        mode = "0750";
        user = "stalwart";
        group = "stalwart";
      };
    };

    systemd.services.stalwart = lib.mkMerge [
      {
        requires = [
          config.foundrix.services.secrets.stalwart-admin-password.service
        ];
        after = [
          config.foundrix.services.secrets.stalwart-admin-password.service
        ];
      }
      (lib.mkIf (cfg.acme.enable && cfg.acme.eabCredentialsFile != null) {
        serviceConfig.EnvironmentFile = [ cfg.acme.eabCredentialsFile ];
      })
    ];

    # ── First-time setup ─────────────────────────────────────────────────

    systemd.services.stalwart-setup-config = {
      description = "Generate Stalwart setup config";
      before = [ "stalwart-configure.service" ];
      requiredBy = [ "stalwart-configure.service" ];

      serviceConfig = {
        Type = "oneshot";
        RemainAfterExit = true;
        RuntimeDirectory = "stalwart-setup";
        RuntimeDirectoryMode = "0750";

        ExecStart = pkgs.writeScript "generate-stalwart-config" ''
          #!${lib.getExe python3}
          from pathlib import Path
          Path("/run/stalwart-setup/desired-state.json").write_text(${builtins.toJSON desiredState})
        '';
      };
    };

    systemd.services.stalwart-configure = {
      description = "Configure Stalwart mail server";
      requires = [
        "stalwart.service"
        zitadelCfg.configureService
      ];
      after = [
        "stalwart.service"
        zitadelCfg.configureService
      ];
      requiredBy = lib.optionals cfg.caddy.enable [ "caddy.service" ];
      before = lib.optionals cfg.caddy.enable [ "caddy.service" ];

      serviceConfig = {
        Type = "oneshot";
        RemainAfterExit = true;
        TimeoutStartSec = "infinity";
        ExecStart = "${lib.getExe pkgs.deno} run --allow-read --allow-net ${configureScript} /run/stalwart-setup/desired-state.json";
      };
    };

    # Address management for the self-service page. Deliberately not part of
    # stalwart-configure: that converges once at deploy, while this answers
    # interactive requests — and it is the only holder of the fallback-admin
    # credential that is reachable (indirectly, through Caddy) from a browser.
    systemd.services.stalwart-self-service-api =
      lib.mkIf (cfg.selfService.enable && cfg.selfService.adminProvisioning)
        {
          description = "Privileged address management for the mail self-service page";
          wants = [ "stalwart.service" ];
          after = [ "stalwart.service" ];
          wantedBy = [ "multi-user.target" ];

          serviceConfig = {
            ExecStart = "${lib.getExe pkgs.deno} run --allow-read --allow-net --allow-env=CREDENTIALS_DIRECTORY ${tsScripts}/stalwart-self-service-api.ts ${selfServiceApiSpec}";
            DynamicUser = true;
            LoadCredential = [ "admin-password:${adminPasswordPath}" ];
            # Deno insists on a writable cache directory for its transpiled
            # modules; with DynamicUser there is no home to put it in.
            Environment = [ "DENO_DIR=%T/deno-cache" ];
            Restart = "on-failure";
            RestartSec = "5s";
          };
        };

    # ── oauth2-proxy (OIDC authentication gate for admin) ────────────────

    services.oauth2-proxy = {
      enable = true;
      provider = "oidc";
      redirectURL = "https://${primaryDomain}/oauth2/callback";
      httpAddress = "127.0.0.1:4180";
      email.domains = [ "*" ];
      keyFile = authEnvFile;
      extraConfig = {
        oidc-issuer-url = "https://${cfg.ssoDomain}";
        oidc-groups-claim = "urn:zitadel:iam:org:project:roles";
        prompt = "select_account";
        scope = "openid email profile urn:zitadel:iam:org:project:roles";
        skip-provider-button = "true";
        reverse-proxy = "true";
        upstream = "static://200";
        code-challenge-method = "S256";
        set-xauthrequest = "true";
      };
    };

    systemd.services.stalwart-auth-config = {
      description = "Assemble oauth2-proxy env file from OIDC credentials";
      requires = [
        zitadelCfg.configureService
        config.foundrix.services.secrets.oauth2-proxy-cookie-secret.service
      ];
      after = [
        zitadelCfg.configureService
        config.foundrix.services.secrets.oauth2-proxy-cookie-secret.service
      ];
      before = [ "oauth2-proxy.service" ];
      requiredBy = [ "oauth2-proxy.service" ];

      serviceConfig = {
        Type = "oneshot";
        RemainAfterExit = true;
        RuntimeDirectory = "stalwart-auth";
        RuntimeDirectoryMode = "0700";
        LoadCredential = [
          "cookie-secret:${cookieSecretPath}"
        ];

        ExecStart = pkgs.writeScript "stalwart-auth-config" ''
          #!${lib.getExe python3}
          import base64, os
          from pathlib import Path

          creds = dict(
              line.split("=", 1)
              for line in Path("${oauth2ProxyCredsPath}").read_text().strip().split("\n")
              if "=" in line
          )
          client_id = creds["CLIENT_ID"]
          client_secret = creds["CLIENT_SECRET"]

          cred_dir = os.environ["CREDENTIALS_DIRECTORY"]
          cookie_raw = Path(f"{cred_dir}/cookie-secret").read_bytes()
          cookie_b64 = base64.urlsafe_b64encode(cookie_raw).decode()

          env_path = Path("${authEnvFile}")
          env_path.write_text(
              f"OAUTH2_PROXY_CLIENT_ID={client_id}\n"
              f"OAUTH2_PROXY_CLIENT_SECRET={client_secret}\n"
              f"OAUTH2_PROXY_COOKIE_SECRET={cookie_b64}\n"
          )
          env_path.chmod(0o600)
          print(f"Wrote oauth2-proxy env file to {env_path}")
        '';
      };
    };

    systemd.services.oauth2-proxy = {
      requires = [
        "stalwart-auth-config.service"
        "caddy.service"
      ];
      after = [
        "stalwart-auth-config.service"
        "caddy.service"
      ];
      serviceConfig = {
        RestartSec = "5s";
        StartLimitIntervalSec = 300;
        StartLimitBurst = 30;
      };
    };

    # ── Self-service Caddy env ───────────────────────────────────────────

    systemd.services.stalwart-caddy-env = lib.mkIf (cfg.caddy.enable && cfg.selfService.enable) {
      description = "Generate self-service OIDC config for Caddy";
      requires = [ zitadelCfg.configureService ];
      after = [ zitadelCfg.configureService ];
      before = [ "caddy.service" ];
      requiredBy = [ "caddy.service" ];

      serviceConfig = {
        Type = "oneshot";
        RemainAfterExit = true;
        ExecStart = pkgs.writeShellScript "stalwart-caddy-env" ''
          client_id=$(cat "${selfServiceClientIdPath}")
          echo "MAIL_SELF_SERVICE_CLIENT_ID=$client_id" > /run/stalwart-caddy.env
          chmod 600 /run/stalwart-caddy.env
        '';
      };
    };

    systemd.services.caddy.serviceConfig.EnvironmentFile = lib.mkIf (
      cfg.caddy.enable && cfg.selfService.enable
    ) (lib.mkAfter [ "/run/stalwart-caddy.env" ]);

    # ── Caddy virtual hosts ──────────────────────────────────────────────

    services.caddy.virtualHosts = lib.mkIf cfg.caddy.enable (
      let
        corsOrigins = [
          "https://${primaryDomain}"
        ]
        ++ lib.optional (cfg.webmailDomain != null) "https://${cfg.webmailDomain}";
        corsOriginList = builtins.concatStringsSep ", " (map (o: ''"${o}"'') corsOrigins);
        adminRolePattern = ''\b${cfg.zitadel.adminRoleKey}\b'';

        # The protocol surface a mail client reaches. Every mail hostname
        # serves it, because a client that found the host through an MX record
        # or an autoconfig lookup may address any of them.
        # /dav carries CalDAV/CardDAV: the .well-known discovery endpoints
        # redirect clients there, so it has to be part of the same surface.
        # Bare and wildcard both, like /jmap: a path matcher on /dav/* lets
        # PROPFIND /dav fall through to the sign-in redirect.
        apiPaths = "/.well-known/* /auth/* /authorize/* /jmap/* /jmap /mail/* /dav/* /dav /autodiscover/*";

        acmeChallenge = ''
          handle /.well-known/acme-challenge/* {
            reverse_proxy localhost:${toString cfg.httpPort}
          }
        '';
      in
      {
        # Canonical mail hostname — admin UI, JMAP, oauth2-proxy, self-service
        ${primaryDomain} = {
          logFormat = lib.mkForce ''
            level INFO
            output stdout
            format json
          '';
          extraConfig = ''
            ${cfg.caddy.extraTlsConfig}
            header {
              defer
              -Server
              -Via
            }

            header {
              Strict-Transport-Security "max-age=31536000"
              X-Content-Type-Options nosniff
            }

            handle /oauth2/* {
              reverse_proxy 127.0.0.1:4180
            }

            ${lib.optionalString (cfg.webmailDomain != null) ''
              handle /.well-known/webfinger {
                route {
                  header Access-Control-Allow-Origin "https://${cfg.webmailDomain}"
                  header Vary Origin
                  header Access-Control-Allow-Methods "GET, OPTIONS"
                  header Access-Control-Allow-Headers "Accept, Content-Type"
                  header Access-Control-Max-Age 86400
                  header Content-Type "application/jrd+json"
                  @options method OPTIONS
                  respond @options 204
                  respond `{"subject":"https://${primaryDomain}","links":[{"rel":"http://openid.net/specs/connect/1.0/issuer","href":"https://${cfg.ssoDomain}"}]}`
                }
              }
            ''}

            @api path ${apiPaths}
            handle @api {
              @allowed_origin expression {http.request.header.Origin} in [${corsOriginList}]
              header @allowed_origin Access-Control-Allow-Origin {http.request.header.Origin}
              header @allowed_origin Vary Origin
              header @allowed_origin Access-Control-Allow-Methods "GET, POST, OPTIONS"
              header @allowed_origin Access-Control-Allow-Headers "Authorization, Content-Type"
              header @allowed_origin Access-Control-Max-Age 86400
              # Only genuine CORS preflights, which always carry this header.
              # A bare `method OPTIONS` matcher also swallowed the OPTIONS
              # probe DAV clients use for capability discovery, answering it
              # without the DAV: header Stalwart would have sent — and DAVx5
              # read that as "no CalDAV/CardDAV service here".
              @preflight {
                method OPTIONS
                header Access-Control-Request-Method *
              }
              respond @preflight 204
              reverse_proxy 127.0.0.1:${toString cfg.httpPort}
            }

            handle {
              forward_auth 127.0.0.1:4180 {
                uri /oauth2/auth
                copy_headers X-Auth-Request-User X-Auth-Request-Groups
                @error status 401
                handle_response @error {
                  redir * /oauth2/sign_in?rd={scheme}://{host}{uri}
                }
              }

              ${lib.optionalString cfg.selfService.enable ''
                handle /self-service-config.json {
                  header Content-Type "application/json"
                  respond `{"clientId":"{$MAIL_SELF_SERVICE_CLIENT_ID}","issuer":"https://${cfg.ssoDomain}","adminRole":"${cfg.zitadel.adminRoleKey}","orgDomains":${builtins.toJSON cfg.orgDomains},"adminProvisioning":${lib.boolToString cfg.selfService.adminProvisioning}}`
                }
              ''}

              ${lib.optionalString (cfg.selfService.enable && cfg.selfService.adminProvisioning) ''
                # Before the static /self-service* handler, which would
                # otherwise swallow the path into index.html.
                handle /self-service/api/* {
                  reverse_proxy 127.0.0.1:${toString cfg.selfService.apiPort}
                }
              ''}

              handle /api/* {
                reverse_proxy 127.0.0.1:${toString cfg.httpPort}
              }

              ${lib.optionalString cfg.selfService.enable ''
                handle_path /self-service* {
                  header Content-Security-Policy "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' https:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"
                  root * ${selfServiceDir}
                  try_files {path} /index.html
                  file_server
                }
              ''}

              @admin header_regexp X-Auth-Request-Groups ${adminRolePattern}
              handle @admin {
                reverse_proxy 127.0.0.1:${toString cfg.httpPort}
              }

              ${lib.optionalString cfg.selfService.enable ''
                handle {
                  header Content-Security-Policy "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' https:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"
                  root * ${selfServiceDir}
                  try_files {path} /index.html
                  file_server
                }
              ''}
            }
          '';
        };

      }
      # Secondary mail hostnames — serve the protocol surface a client may
      # have been pointed at, redirect everything human-facing to the
      # canonical hostname so the admin UI and its OIDC session live at one
      # origin only.
      // lib.genAttrs secondaryDomains (_: {
        extraConfig = ''
          ${cfg.caddy.extraTlsConfig}
          ${lib.optionalString cfg.acme.enable acmeChallenge}
          @api path ${apiPaths}
          handle @api {
            reverse_proxy 127.0.0.1:${toString cfg.httpPort}
          }
          handle {
            redir https://${primaryDomain}{uri} permanent
          }
        '';
      })
      # ACME http-01 challenge handler + HTTPS redirect, per mail hostname.
      // lib.optionalAttrs cfg.acme.enable (
        lib.genAttrs (map (domain: "http://${domain}") cfg.domains) (_: {
          extraConfig = ''
            ${acmeChallenge}
            handle {
              redir https://{host}{uri} permanent
            }
          '';
        })
      )
      # MTA-STS policy, per address domain. Every mail hostname is listed:
      # each is a valid MX target with a certificate of its own, so an
      # address domain may point its MX at whichever one it likes without
      # this policy having to know which.
      // lib.genAttrs (map (org: "mta-sts.${org}") allAddressDomains) (_: {
        extraConfig = ''
          handle /.well-known/mta-sts.txt {
            header Content-Type "text/plain"
            respond "version: STSv1
          mode: enforce
          ${lib.concatMapStringsSep "\n" (domain: "mx: ${domain}") cfg.domains}
          max_age: 604800
          "
          }
          handle {
            respond "Not Found" 404
          }
        '';
      })
      # Thunderbird autoconfig and Outlook autodiscover, per address domain:
      # a client discovers settings under the domain it was given an address
      # at, never under the mail hostname.
      //
        lib.genAttrs
          (
            map (org: "autoconfig.${org}") allAddressDomains
            ++ map (org: "autodiscover.${org}") allAddressDomains
          )
          (_: {
            extraConfig = ''
              ${cfg.caddy.extraTlsConfig}
              reverse_proxy 127.0.0.1:${toString cfg.httpPort}
            '';
          })
    );

    # ── Firewall ─────────────────────────────────────────────────────────

    networking.firewall.allowedTCPPorts = [
      25
      465
      587
      993
    ];
  };
}
