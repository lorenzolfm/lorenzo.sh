FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY --chown=101:101 index.html styles.css app.js /usr/share/nginx/html/
COPY --chown=101:101 assets/ /usr/share/nginx/html/assets/
