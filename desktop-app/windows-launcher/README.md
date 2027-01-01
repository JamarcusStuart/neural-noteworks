# Two-item portable Windows layout

Extract All into an empty folder. Keep App beside Neural Noteworks.exe. The launcher starts the unchanged copy inside App. Create a Windows shortcut to the outer launcher if desired.

To rebuild with Zig 0.13.0 and Python 3, put the prior portable archive here as original.zip and run

```sh
unzip -p original.zip resources/app/noteworks.ico > noteworks.ico
zig rc -fo app.res launcher.rc
zig cc -target x86_64-windows-gnu -Os -fno-stack-protector -c launcher.c -o app.o
zig cc -target x86_64-windows-gnu -nostdlib -Wl,--subsystem,windows -Wl,--entry,WinMainCRTStartup app.o app.res -lkernel32 -luser32 -o "Neural Noteworks.exe"
python3 pack.py original.zip clean.zip
```
