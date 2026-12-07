let
  src = builtins.fetchTree {
    type = "github";
    owner = "ohmyzsh";
    repo = "ohmyzsh";
    # chore: update oh-my-zsh revision to latest commit
    # git ls-remote https://github.com/ohmyzsh/ohmyzsh.git HEAD
    # nix flake prefetch github:ohmyzsh/ohmyzsh/<rev> --json | jq -r .hash
    rev = "2dee1cb94f5221de0bc13f4f3fa3680d58207f9e";
    narHash = "sha256-y5I3Ejb2hB9rrMzGzZWi2krAEY4DsTMCaO24YZwYfpY=";
  };
in
{
  plugins = map (
    name:
    let
      dir = "${src}/plugins/${name}";
    in
    if builtins.pathExists dir then
      {
        inherit name;
        src = dir;
        file = "${name}.plugin.zsh";
      }
    else
      throw "oh-my-zsh at ${src.rev} does not have a plugin named \"${name}\""
  );
}
