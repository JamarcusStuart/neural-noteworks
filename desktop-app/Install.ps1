$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$ProgressPreference = 'SilentlyContinue'
$root = Join-Path $env:LOCALAPPDATA 'NeuralNoteworks'
$dest = Join-Path $root ('Desktop-040-' + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -Type Directory -Path $dest -Force | Out-Null
$zip = Join-Path $dest 'runtime.zip'
Write-Host 'Downloading Electron for Windows x64...'
Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/electron/electron/releases/download/v45.8.3/electron-v45.8.3-win32-x64.zip' -OutFile $zip
if ((Get-FileHash $zip).Hash -ne 'ecd177071a451c969516cc945187ea1c9dcd5c95804c852081e8d36a994c7600') {throw 'Runtime checksum mismatch'}
Expand-Archive -LiteralPath $zip -DestinationPath $dest -Force
Remove-Item -LiteralPath $zip
$app = Join-Path $dest 'resources\app'
New-Item -Type Directory -Path $app | Out-Null
if ((Get-FileHash app.zip).Hash -ne 'b856db80f50063eda1215d87c1667c059c5423e581d0612861fccd781b380174') {throw 'App checksum mismatch'}
Expand-Archive -LiteralPath (Join-Path $PSScriptRoot 'app.zip') -DestinationPath $app
$exe = Join-Path $dest 'electron.exe'
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in @('Desktop','Programs')) {
 $link = $shell.CreateShortcut((Join-Path ($shell.SpecialFolders.Item($folder)) 'Neural Noteworks.lnk'))
 $link.TargetPath = $exe
 $link.WorkingDirectory = $dest
 $link.IconLocation = (Join-Path $app 'noteworks.ico') + ',0'
 $link.Save()
}
Start-Process -FilePath $exe -WorkingDirectory $dest
