# Support for connected Apple devices
{ pkgs, ... }:
{
  services.usbmuxd = {
    enable = true;
    package = pkgs.usbmuxd2;
  };
  # ifuse mounts devices through fusermount3.
  programs.fuse.enable = true;
  environment.systemPackages = with pkgs; [
    ifuse
    libimobiledevice
    idevicerestore
  ];
}
