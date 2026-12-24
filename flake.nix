{
  description = "lorenzo.sh — a personal site that is also a radio";

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-unstable";
  };

  outputs =
    { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      revision = self.rev or self.dirtyRev or "unknown";

      site = pkgs.callPackage ./nix/site.nix { };
      server = pkgs.callPackage ./nix/server.nix { inherit site; };
      # The cluster node is a Raspberry Pi. Its nginx comes prebuilt from
      # cache.nixos.org and the rest is files, so nothing here is emulated.
      image = pkgs.callPackage ./nix/image.nix {
        inherit revision;
        server = nixpkgs.legacyPackages.aarch64-linux.callPackage ./nix/server.nix {
          inherit site;
          inherit (pkgs) writeText;
        };
      };
      deploy = pkgs.callPackage ./nix/deploy.nix {
        inherit image;
        checks = self.checks.${system};
      };
    in
    {
      packages.${system} = {
        inherit deploy image site;
        default = site;
      };

      # garimpo builds each of these on every pull request.
      checks.${system} = {
        inherit image site;
        fmt = pkgs.runCommand "fmt" { nativeBuildInputs = [ pkgs.nixfmt ]; } ''
          nixfmt --check ${./flake.nix} ${./nix}/*.nix
          touch "$out"
        '';
        links = pkgs.runCommand "links" { nativeBuildInputs = [ pkgs.python3 ]; } ''
          python3 ${./nix/check-links.py} ${site}
          touch "$out"
        '';
        worlds = pkgs.runCommand "worlds" { nativeBuildInputs = [ pkgs.nodejs ]; } ''
          node ${./nix/check-worlds.mjs} ${site}
          touch "$out"
        '';
        serve = pkgs.runCommand "serve" { nativeBuildInputs = [ pkgs.curl ]; } ''
          bash ${./nix/check-serve.sh} ${site} ${server.program} ${server.config}
          touch "$out"
        '';
      };

      formatter.${system} = pkgs.nixfmt-tree;

      # `serve` shows the working copy on http://localhost:8000.
      devShells.${system}.default = pkgs.mkShell {
        packages = [
          pkgs.nodejs
          (pkgs.writeShellScriptBin "serve" "exec ${pkgs.python3}/bin/python3 -m http.server --bind 127.0.0.1 \"\${1:-8000}\"")
        ];
      };
    };
}
