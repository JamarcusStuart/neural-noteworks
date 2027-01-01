from zipfile import ZipFile,ZIP_DEFLATED
import sys,hashlib
from pathlib import Path
exe='Neural Noteworks.exe'
old,out=sys.argv[1:]
with ZipFile(old) as a:
 with ZipFile(out,'x',ZIP_DEFLATED,compresslevel=3) as b:
  b.write(exe)
  for f in a.namelist():
   if not f.endswith('/'):b.writestr('App/'+f,a.read(f))
 with ZipFile(out) as b:
  assert {p.split('/')[0] for p in b.namelist()}=={exe,'App'}
  assert b.read(exe)==Path(exe).read_bytes()
  assert 'App/'+exe in b.namelist()
  for f in a.namelist():
   if not f.endswith('/'):assert a.read(f)==b.read('App/'+f)
  print(len(b.namelist()),'files verified')
