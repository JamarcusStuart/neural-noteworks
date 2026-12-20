FROM postgres:17-alpine
COPY --chmod=644 setup/*.sql /schema/
COPY --chmod=644 backend/drizzle/*.sql /base/
RUN chmod 0755 /schema /base
RUN for f in /base/*.sql; do cat "$f"; echo; done > /schema/base.sql
RUN chmod 0644 /schema/*.sql
COPY --chmod=755 setup/init.sh /docker-entrypoint-initdb.d/01-init.sh
