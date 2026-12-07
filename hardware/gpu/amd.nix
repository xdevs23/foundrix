{
  lib,
  pkgs,
  pkgsUnstable,
  namespaced,
  namespacedCfg,
  ...
}:
{

  options = namespaced __curPos {
    overclocking.unlock = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Whether to unlock the graphics card to support OC/UC/OV/UV features";
    };
    useUnstablePackages = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Whether to use the latest packages of Mesa and ROCm from nixpkgs-unstable";
    };
    isSupported = lib.mkOption {
      type = lib.types.bool;
      default = true;
      readOnly = true;
      description = "Whether AMD GPU hardware is supported";
    };
    upstreamRocmPackages = lib.mkOption {
      type = with lib.types; nullOr (lazyAttrsOf anything);
      default = null;
      description = "Where to get ROCm packages from before performing any changes to it";
    };
    rocmPackages = lib.mkOption {
      type = with lib.types; nullOr (lazyAttrsOf anything);
      default = null;
      description = "Final ROCm packages, possibly modified";
    };
    rocmScript = lib.mkOption {
      description = "Generate a shell script package that prepares your script for proper ROCm usage";
      type = with lib.types; functionTo (functionTo package);
      readOnly = true;
      default =
        name: script:
        pkgs.writeShellScriptBin name ''
          gfxver="$(${lib.getExe' (namespacedCfg __curPos).rocmPackages.rocminfo "rocminfo"} | \
            grep 'Name' | grep 'gfx' | head -n1 | ${lib.getExe pkgs.gawk} '{ print $2 }')"
          version_digits=''${gfxver#gfx}
          num_digits=''${#version_digits}
          if [ "$num_digits" -eq 4 ]; then
            major=''${version_digits:0:2}
            minor=''${version_digits:2:1}
            patch=''${version_digits:3:1}
          elif [ "$num_digits" -eq 3 ]; then
            major=''${version_digits:0:1}
            minor=''${version_digits:1:1}
            patch=''${version_digits:2:1}
          fi
          if [ "$version_digits" == "1103" ]; then
            # 1103 is not supported, it just does not appear in the list, let's use 1102 instead
            patch=2
          fi
          export HSA_OVERRIDE_GFX_VERSION="$major.$minor.$patch"
          ${script}
        '';
    };
    gpuTargets = lib.mkOption {
      description = "Which GPU targets to support. Defaults to rocmPackages.clr.gpuTargets (all)";
      type = with lib.types; nullOr (listOf str);
      default = null;
    };
  };

  config =
    let
      cfg = namespacedCfg __curPos;
      # certain packages don't have support for newer targets – thus let's add something to fix errors
      minGpuTargets = [ "gfx1030" ];
      effectiveGpuTargets = if cfg.gpuTargets == null then null else (minGpuTargets ++ cfg.gpuTargets);
      amdgpuClocks = pkgs.stdenv.mkDerivation rec {
        name = "amdgpu-clocks";
        src = pkgs.fetchFromGitHub {
          owner = "sibradzic";
          repo = name;
          # chore: update amdgpu-clocks revision
          # git ls-remote https://github.com/sibradzic/amdgpu-clocks.git HEAD
          # nix-prefetch-url --unpack https://github.com/sibradzic/amdgpu-clocks/archive/<rev>.tar.gz | nix hash convert --hash-algo sha256 --to sri
          rev = "906127368b371b0cd0fa1328ca4cb4c50dbf3b7a";
          hash = "sha256-lvmWHexaGjTsGM5Ge2/vqcH7TlYoJVbtE5Ap4tL8vtI=";
        };
        installPhase = ''
          mkdir -p $out/bin
          install -Dm755 ${name} $out/bin/${name}
        '';
      };
    in
    lib.mkMerge [
      (namespaced __curPos {
        upstreamRocmPackages =
          if (namespacedCfg __curPos).useUnstablePackages then
            pkgsUnstable.rocmPackages
          else
            pkgs.rocmPackages;
        rocmPackages =
          let
            cfg = (namespacedCfg __curPos);
            upstream = cfg.upstreamRocmPackages;
          in
          upstream;
      })
      {
        nixpkgs.config.rocmSupport = cfg.isSupported;
        nixpkgs.config.rocmPackages = cfg.rocmPackages;
        nixpkgs.overlays = [
          (
            self: super:
            if (cfg.gpuTargets != null) then
              {
                rocmPackages = super.rocmPackages.overrideScope (
                  final: prev: {
                    clr = super.rocmPackages.clr // {
                      gpuTargets = effectiveGpuTargets;
                      localGpuTargets = effectiveGpuTargets;
                    };
                  }
                );
              }
            else
              { }
          )
        ];
        nixpkgs-unstable.overlays = [
          (
            self: super:
            if (cfg.gpuTargets != null) then
              {
                rocmPackages = super.rocmPackages.overrideScope (
                  final: prev: {
                    clr = super.rocmPackages.clr // {
                      gpuTargets = effectiveGpuTargets;
                      localGpuTargets = effectiveGpuTargets;
                    };
                  }
                );
              }
            else
              { }
          )
        ];
        boot.kernelParams = lib.optional cfg.overclocking.unlock "amdgpu.ppfeaturemask=0xfff7ffff";

        environment.systemPackages =
          let
            packageSet = if cfg.useUnstablePackages then pkgsUnstable else pkgs;
          in
          with packageSet;
          [
            opencl-headers
            clinfo
            amdgpu_top
            vulkan-tools
            (if lib.versionAtLeast packageSet.lib.version "27.04" then nvtop else nvtopPackages.amd)
          ]
          ++ (if cfg.overclocking.unlock then [ amdgpuClocks ] else [ ]);

        hardware.amdgpu.initrd.enable = true;
        # Do not set this to true because the code after it already does the same
        hardware.amdgpu.opencl.enable = lib.mkForce false;
        hardware.enableRedistributableFirmware = lib.mkDefault true;
        hardware.graphics = {
          enable = true;
          enable32Bit = pkgs.stdenv.hostPlatform.isx86_64;
          extraPackages = with (if cfg.useUnstablePackages then pkgsUnstable else pkgs); [
            rocmPackages.clr
            rocmPackages.clr.icd
          ];
        };
      }
    ];
}
