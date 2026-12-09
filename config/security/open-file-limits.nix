{ lib, ... }:
let
  openFileLimit = 2097152;
in
{
  security.pam.loginLimits = [
    {
      type = "hard";
      domain = "*";
      item = "nofile";
      value = toString openFileLimit;
    }
  ];

  systemd.settings.Manager.DefaultLimitNOFILE = lib.mkDefault openFileLimit;
}
