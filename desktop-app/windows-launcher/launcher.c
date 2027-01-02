#define UNICODE
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
static WCHAR path[32768], dir[32768];
static STARTUPINFOW start;
static PROCESS_INFORMATION process;
void WinMainCRTStartup(void) {
    const WCHAR suffix[] = L"App\\Neural Noteworks.exe";
    DWORD n = GetModuleFileNameW(NULL, path, ARRAYSIZE(path));
    if (!n || n >= ARRAYSIZE(path)) goto fail;
    while (n && path[n-1] != L'\\') --n;
    if (!n || n + ARRAYSIZE(suffix) > ARRAYSIZE(path)) goto fail;
    for (DWORD i=0; i<ARRAYSIZE(suffix); ++i) path[n+i]=suffix[i];
    for (DWORD i=0; i<n+3; ++i) dir[i]=path[i];
    start.cb=sizeof(start);
    if (!CreateProcessW(path,NULL,NULL,NULL,FALSE,0,NULL,dir,&start,&process)) goto fail;
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    ExitProcess(0);
fail:
    MessageBoxW(NULL,L"Could not start Neural Noteworks. Extract the entire ZIP and keep the App folder next to this launcher.",L"Neural Noteworks",MB_OK|MB_ICONERROR);
    ExitProcess(1);
}
unsigned long _tls_index;
