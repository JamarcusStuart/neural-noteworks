import os
from pathlib import Path
import sys
import tempfile
import unittest
import hashlib
import tarfile
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "setup"))
import config
from verify_media_test_helper import check_test_media

class Test(unittest.TestCase):
    def setUp(self):
        self.v = dict.fromkeys(config.SECRET_KEYS, "a"*64)
        self.v.update(PROJECT_NAME="noteworks-live", WEB_PORT="3012", APP_ORIGIN="https://notes.example.test:1999", NODE_ENV="production", HTTPS_PORT="1999", HTTPS_BIND="127.0.0.1", APP_SUBNET="172.30.199.0/29", PROXY_IP="172.30.199.2", APP_DYNAMIC_RANGE="172.30.199.4/30", TLS_CERT_DIR="/etc/neural-noteworks/noteworks-live", DATA_DIR="/srv/noteworks-example/data")
    def test_production(self):
        self.assertEqual(config.validate(self.v), ("noteworks-live", "https"))
        for key, value in (("APP_ORIGIN","http://notes.example.test:1999"),("HTTPS_PORT","2000"),("PROXY_IP","172.30.199.3"),("APP_DYNAMIC_RANGE","172.30.199.0/30"),("NODE_ENV","test"),("DATA_DIR","/mnt/../bad"),("PROJECT_NAME","Bad"),("AUTH_PASSWORD","bad")):
            with self.subTest(key=key), self.assertRaises(ValueError):
                config.validate(self.v | {key:value})
    def test_permissions(self):
        old=Path.cwd()
        with tempfile.TemporaryDirectory() as d:
            try:
                os.chdir(d)
                config.write(self.v, create=True)
                self.assertEqual(config.load(),self.v)
                self.assertEqual(Path(".env").stat().st_mode & 0o777,0o600)
                with self.assertRaises(FileExistsError): config.write(self.v,create=True)
                Path(".env").chmod(0o644)
                with self.assertRaises(ValueError): config.load()
            finally:
                os.chdir(old)
    def test_media(self):
        check_test_media()

if __name__ == "__main__":
    unittest.main()
