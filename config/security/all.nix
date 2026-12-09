{ foundrixModules, ... }:
{
  imports = with foundrixModules.config.security; [
    linux-fs
    linux-kernel
    network
    open-file-limits
    userspace
  ];
}
