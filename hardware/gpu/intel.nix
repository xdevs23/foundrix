{
  options,
  lib,
  pkgs,
  pkgsUnstable,
  namespaced,
  namespacedCfg,
  ...
}:
let
  # The compute runtime of a package set, with a Level Zero driver that finds the libraries it
  # opens at run time. See docs/intel-gpu.md.
  computeRuntime =
    packageSet:
    let
      raytracingSupport = packageSet.callPackage ./intel-compute-runtime/raytracing-support { };
    in
    packageSet.callPackage ./intel-compute-runtime {
      level-zero-raytracing-support = raytracingSupport;
    };
in
{
  options = namespaced __curPos {
    rgbFix = lib.mkEnableOption "full range RGB fix for non-compliant monitors";
    useUnstablePackages = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Whether to use the latest packages of Mesa and XPU from nixpkgs-unstable";
    };
    isSupported = lib.mkOption {
      type = lib.types.bool;
      default = true;
      readOnly = true;
      description = "Whether Intel GPU hardware is supported";
    };
    xpuPackages = lib.mkOption {
      type = with lib.types; listOf package;
      default =
        let
          packageSet = if (namespacedCfg __curPos).useUnstablePackages then pkgsUnstable else pkgs;
        in
        with packageSet;
        [
          level-zero
          (computeRuntime packageSet)
          intel-media-driver
          vpl-gpu-rt
          libva-vdpau-driver
          libvdpau-va-gl
          mesa
          ocl-icd
          oneDNN
        ];
      description = "XPU packages to use";
    };
  };

  config =
    let
      cfg = namespacedCfg __curPos;
      hasLinuxNitrous = builtins.hasAttr "linux-nitrous" options;
      intelRgbFix = pkgs.writeShellScript "intel-rgb-fix" ''
        while ! ${lib.getExe' pkgs.libdrm "proptest"} -M xe -D /dev/dri/card* 2>/dev/null | grep -q "Broadcast RGB"; do
          sleep 0.5
        done

        ${lib.getExe' pkgs.libdrm "proptest"} -M xe -D /dev/dri/card* | grep -E "^Connector [0-9]+" | while read -r line; do
          connector=$(echo "$line" | ${lib.getExe pkgs.gawk} '{print $2}')

          prop_info=$(${lib.getExe' pkgs.libdrm "proptest"} -M xe -D /dev/dri/card* | grep -B9999999 "Connector $connector" | grep "Broadcast RGB" | head -n1)
          prop_id=$(echo "$prop_info" | sed -re "s/[^0-9]*?([0-9]+).*?/\\1/")

          if [ -n "$prop_id" ]; then
            ${lib.getExe' pkgs.libdrm "proptest"} -M xe -D /dev/dri/card* "$connector" connector "$prop_id" 1
          fi
        done
      '';
    in
    lib.mkMerge [
      rec {
        boot.initrd.kernelModules = [ "xe" ];
        environment.variables = {
          VDPAU_DRIVER = "va_gl";
          LIBVA_DRIVER_NAME = "iHD";
          ZES_ENABLE_SYSMAN = 1;
          SYCL_DEVICE_FILTER = "level_zero:gpu";
        };
        environment.systemPackages =
          let
            packageSet = if cfg.useUnstablePackages then pkgsUnstable else pkgs;
          in
          with packageSet;
          [
            intel-gmmlib
            opencl-headers
            sycl-info
            oneDNN
            intel-graphics-compiler
            intel-gpu-tools
            clinfo
            libva-utils
            vulkan-tools
            (if lib.versionAtLeast packageSet.lib.version "27.04" then nvtop else nvtopPackages.intel)
          ];
        hardware.enableRedistributableFirmware = true;
        hardware.graphics = {
          enable = true;
          extraPackages = cfg.xpuPackages;
        };

        services.udev = lib.optionalAttrs cfg.rgbFix {
          extraRules = ''
            ACTION=="add", SUBSYSTEM=="drm", KERNEL=="card[0-9]", DRIVERS=="xe", TAG+="systemd", ENV{SYSTEMD_WANTS}+="intel-rgb-fix.service"
            ACTION=="change", SUBSYSTEM=="drm", ENV{HOTPLUG}=="1", TAG+="systemd", ENV{SYSTEMD_WANTS}+="intel-rgb-fix.service"
          '';
        };

        systemd.services =
          (lib.optionalAttrs cfg.rgbFix {
            intel-rgb-fix = {
              description = "Fix Intel RGB Range";

              serviceConfig = {
                Type = "oneshot";
                ExecStart = "-${intelRgbFix}";
                RemainAfterExit = false;
                StandardOutput = "journal";
                StandardError = "journal";
                PrivateDevices = false;
                ProtectKernelTunables = false;
                ProtectControlGroups = false;
                ProtectHome = false;
                PrivateTmp = false;
              };
            };
          })
          // {
            jellyfin.environment.LIBVA_DRIVER_NAME = "iHD";
          };

        boot.initrd.systemd.services.intel-rgb-fix = lib.mkIf (
          systemd.services ? intel-rgb-fix
        ) systemd.services.intel-rgb-fix;

        boot.initrd.services.udev.rules = lib.mkIf cfg.rgbFix services.udev.extraRules;

      }
      (lib.optionalAttrs hasLinuxNitrous {
        linux-nitrous.enableDrmXe = true;
      })
    ];
}
