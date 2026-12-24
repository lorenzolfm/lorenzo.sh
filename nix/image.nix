{
  dockerTools,
  revision,
  server,
}:
dockerTools.buildLayeredImage {
  name = "lorenzosh";
  tag = "local";
  architecture = "arm64";
  # apps/lorenzosh/app.yaml in homelab runs it as 101 too.
  extraCommands = "mkdir -m 1777 tmp";
  config = {
    Cmd = server.start;
    User = "101:101";
    ExposedPorts."8080/tcp" = { };
    Labels = {
      "org.opencontainers.image.source" = "https://github.com/lorenzolfm/lorenzo.sh";
      "org.opencontainers.image.revision" = revision;
    };
  };
}
