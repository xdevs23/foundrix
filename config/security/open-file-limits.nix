{ lib, ... }:
let
  openFileLimit = 2097152;
  selectFdSetSize = 1024;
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

  systemd.settings.Manager.DefaultLimitNOFILE = lib.mkDefault "${toString selectFdSetSize}:${toString openFileLimit}";
}
