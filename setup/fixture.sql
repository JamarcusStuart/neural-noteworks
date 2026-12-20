CREATE ROLE neural_owner NOLOGIN;
CREATE ROLE neural_runtime LOGIN;
CREATE ROLE neural_auth LOGIN;
GRANT CREATE ON DATABASE neural_notes TO neural_owner;
GRANT USAGE, CREATE ON SCHEMA public TO neural_owner;
CREATE ROLE neural_cleanup NOLOGIN;
