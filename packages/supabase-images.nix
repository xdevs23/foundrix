# Docker images for Supabase services
# All images are prefetched by Nix for reproducibility
#
# chore: update supabase docker images
# check https://github.com/supabase/supabase/blob/master/docker/docker-compose.yml for latest tags
# for each image, prefetch with:
#   nix run nixpkgs#nix-prefetch-docker -- --image-name <name> --image-tag <tag>
{ pkgs, ... }:
let
  pullImage = pkgs.dockerTools.pullImage;
in
{
  studio = pullImage {
    imageName = "supabase/studio";
    imageDigest = "sha256:4f8a96d736c1bfb5a5459c4027961b40ea5d58c8326cf7ccdd161a8f9a818925";
    hash = "sha256-kdahihVN1MJxpYoZ6HbX36pwgLPMGWF4jCGXWNbLxKg=";
    finalImageName = "supabase/studio";
    finalImageTag = "2026.11.30-sha-2135b29";
  };

  envoy = pullImage {
    imageName = "envoyproxy/envoy";
    imageDigest = "sha256:1fde8efee875e4e4f6a39a90fe49d9338e1caacce5762034ef9fb4bbb9ad6aed";
    hash = "sha256-75kg8CeORO2pgoh+S92HQAqTkAKL4KLuWuZd6W/lrFg=";
    finalImageName = "envoyproxy/envoy";
    finalImageTag = "v1.39.6";
  };

  auth = pullImage {
    imageName = "supabase/gotrue";
    imageDigest = "sha256:85c8323c05854ba911a8b2968c513e7e1b4cf7ebf75a30124ae923e7127cf01f";
    hash = "sha256-poRzKzJG/wM0fBXwe3TmnHxEuppr+KT3SQX+w+EbK80=";
    finalImageName = "supabase/gotrue";
    finalImageTag = "v2.199.0";
  };

  rest = pullImage {
    imageName = "postgrest/postgrest";
    imageDigest = "sha256:c7cd7e265a85b05248abf53f4473fcec7e327c282d0bd0cf60f1551996d09fcf";
    hash = "sha256-4812EeB0eBT2PIR4S4+/uZ4e4HKzI9RzTDSB3xhBn+Q=";
    finalImageName = "postgrest/postgrest";
    finalImageTag = "v14.18";
  };

  realtime = pullImage {
    imageName = "supabase/realtime";
    imageDigest = "sha256:d7592d8b5dc9dff915ffe4494b32b55cd3e3453f8a60a36ca24e0a97d46b600d";
    hash = "sha256-Z/C3mCv2u8M/knbnUFw0jtB+nmW8fiNAhwHUS/x6eUo=";
    finalImageName = "supabase/realtime";
    finalImageTag = "v2.177.1";
  };

  storage = pullImage {
    imageName = "supabase/storage-api";
    imageDigest = "sha256:4d72e2a446855a8c5e9c91b5772b39a28e9f492ef032bb30f2bb9e9749efca6f";
    hash = "sha256-TNYmoAhoBI8eW2AFzawmeOfX+LosrbVipLfiuPlPDLA=";
    finalImageName = "supabase/storage-api";
    finalImageTag = "v1.98.7";
  };

  imgproxy = pullImage {
    imageName = "ghcr.io/imgproxy/imgproxy";
    imageDigest = "sha256:cad8bfc8031d75efaeab622454f62a3e10dd1fe3a21056d40ab67aed812388cb";
    hash = "sha256-cUr7U3TG3lrIoBoGB1bIaBbWZQYWH/RF/OhJ10YeH4I=";
    finalImageName = "ghcr.io/imgproxy/imgproxy";
    finalImageTag = "v4.0.25";
  };

  meta = pullImage {
    imageName = "supabase/postgres-meta";
    imageDigest = "sha256:fb86956e979d155e44db9ab3a410177de84030472f71ef9119969c2cd50cc025";
    hash = "sha256-GatqVu+OmA8A3V9daku3JeDPHq3H/Z+ud82Z5LY3CnE=";
    finalImageName = "supabase/postgres-meta";
    finalImageTag = "v0.100.1";
  };

  functions = pullImage {
    imageName = "supabase/edge-runtime";
    imageDigest = "sha256:24e7dcf98a5da18ee8bbb2f7ed9de8852bdc482a276d07a4a28312fc12b91deb";
    hash = "sha256-ObzT/NWzI+XNeKFqSXI6VmaUX3uXQ5vKuWhknzFku2o=";
    finalImageName = "supabase/edge-runtime";
    finalImageTag = "v1.79.2";
  };

  supavisor = pullImage {
    imageName = "supabase/supavisor";
    imageDigest = "sha256:f3b520dbbb6cac7963d82a59c853346e69d0fe1d1900128cfe104a1a0b0832cf";
    hash = "sha256-eNjv6RjfTfO/a30ZmeojNhoOdJe/ErTRbcnSDYUhBGM=";
    finalImageName = "supabase/supavisor";
    finalImageTag = "2.10.2";
  };

  postgres =
    (pullImage {
      imageName = "supabase/postgres";
      imageDigest = "sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00";
      hash = "sha256-dncZuKZ8FYrmxa8kv/hbK+HGaYQ6qpcQ/tXViNuW14c=";
      finalImageName = "supabase/postgres";
      finalImageTag = "17.6.1.136";
    }).overrideAttrs
      {
        __structuredAttrs = true;
        unsafeDiscardReferences.out = true;
      };
}
