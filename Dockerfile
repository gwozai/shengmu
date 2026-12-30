FROM nginx:1.31.1@sha256:608a100c71651bf5b773c89083b4a1ad7ef4b2bd05d7a7e552271e03123692ad

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY web/ /srv/shengmu/

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --start-interval=1s \
  CMD curl -fsS http://127.0.0.1:8080/index.html > /dev/null || exit 1
