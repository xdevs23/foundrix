{
  pkgs,
  pkgsUnstable,
  lib,
  config,
  ...
}:
let
  amdGpuSupport = config.foundrix.hardware.gpu.amd.isSupported or false;
  intelGpuSupport = config.foundrix.hardware.gpu.intel.isSupported or false;
  rocmPackages = config.foundrix.hardware.gpu.amd.rocmPackages or [ ];

  llamaPackage =
    if intelGpuSupport then
      pkgsUnstable.llama-cpp-vulkan
    else if amdGpuSupport then
      pkgsUnstable.llama-cpp.override {
        inherit rocmPackages;
        rocmSupport = true;
      }
    else
      pkgsUnstable.llama-cpp;

  rocmScript = config.foundrix.hardware.gpu.amd.rocmScript;

  # llama-cli as `name` and llama-server as `name-server`, both offloading every layer to the GPU.
  gpuOffloadWrappers =
    writeScript: name:
    lib.mapAttrsToList
      (
        wrapperName: program:
        writeScript wrapperName ''
          exec ${lib.getExe' llamaPackage program} -ngl 99 "$@"
        ''
      )
      {
        ${name} = "llama-cli";
        "${name}-server" = "llama-server";
      };
in
{
  environment.systemPackages = [
    llamaPackage
  ]
  ++ lib.optionals amdGpuSupport (gpuOffloadWrappers rocmScript "llama-rocm")
  ++ lib.optionals intelGpuSupport (gpuOffloadWrappers pkgs.writeShellScriptBin "llama-intel")
  ++ gpuOffloadWrappers pkgs.writeShellScriptBin "llama-vulkan";
}
