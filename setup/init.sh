#!/bin/sh
set -eu
cd /schema
psql -Xq -U postgres -d neural_notes -v ON_ERROR_STOP=1 <<'SQL'
\i fixture.sql
SET ROLE neural_owner;
\i base.sql
RESET ROLE;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.workspaces,public.notes,public.folders,public.note_links,public.calendar_events,public.user_preferences TO neural_runtime;
\i video.sql
\i Profile.sql
\i Organize.sql
\i sparks.sql
\i sparks-galaxy.sql
\i Atlas-Force.sql
\i Admin.sql
\i Account-Graph.sql
\i operations.sql
\i first-admin.sql
\getenv runtime_pw RUNTIME_PASSWORD
\getenv auth_pw AUTH_PASSWORD
\getenv cleanup_pw CLEANUP_PASSWORD
ALTER ROLE neural_runtime PASSWORD :'runtime_pw';
ALTER ROLE neural_auth PASSWORD :'auth_pw';
ALTER ROLE neural_cleanup LOGIN PASSWORD :'cleanup_pw';
CREATE TABLE auth_private.installation_ready (ready boolean PRIMARY KEY CHECK (ready));
INSERT INTO auth_private.installation_ready VALUES (true);
SQL
