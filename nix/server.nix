# nginx for the site. The image runs the aarch64 build of this and the `serve`
# check runs the x86 one, with the same settings.
#
# `root` must stay a store path. Every file there has the same timestamp, so
# nginx's usual ETag would not change when a page does. For a store path,
# nixpkgs' nginx uses the path's hash instead.
{
  site,
  nginx,
  writeText,
}:
let
  config = writeText "nginx.conf" ''
    daemon off;
    worker_processes 1;
    pid /tmp/nginx.pid;
    error_log stderr notice;

    events {
        worker_connections 1024;
    }

    http {
        include ${nginx}/conf/mime.types;
        default_type application/octet-stream;
        access_log /dev/stdout;
        sendfile on;
        server_tokens off;

        client_body_temp_path /tmp/client_body;
        proxy_temp_path /tmp/proxy;
        fastcgi_temp_path /tmp/fastcgi;
        uwsgi_temp_path /tmp/uwsgi;
        scgi_temp_path /tmp/scgi;

        server {
            listen 8080;
            listen [::]:8080;

            root ${site};
            index index.html;

            location / {
                try_files $uri $uri/ =404;
            }

            # Behind Cloudflare's tunnel this port and scheme are not the reader's.
            absolute_redirect off;
        }
    }
  '';
in
{
  inherit config;
  program = "${nginx}/bin/nginx";
  start = [
    "${nginx}/bin/nginx"
    "-e"
    "stderr"
    "-c"
    "${config}"
  ];
}
