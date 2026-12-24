{
  checks,
  coreutils,
  gh,
  git,
  image,
  jq,
  lib,
  openssh,
  python3,
  skopeo,
  writeShellApplication,
}:
let
  ci = lib.importTOML ../ci.toml;
  step = lib.findSingle (
    s: s.name == "deploy"
  ) (throw "ci.toml has no deploy step") (throw "ci.toml has two deploy steps") ci.steps;
  required = lib.attrNames checks ++ [ "packages.x86_64-linux.deploy" ];
  missing = lib.subtractLists step.needs required;
  unknown = lib.subtractLists required step.needs;
in
assert lib.assertMsg (
  missing == [ ]
) "the deploy step in ci.toml would not wait for: ${toString missing}";
assert lib.assertMsg (
  unknown == [ ]
) "the deploy step in ci.toml needs jobs that do not exist: ${toString unknown}";
writeShellApplication {
  name = "deploy";
  runtimeInputs = [
    coreutils
    gh
    git
    jq
    openssh
    python3
    skopeo
  ];
  runtimeEnv.IMAGE = image;
  text = lib.readFile ./deploy.sh;
}
