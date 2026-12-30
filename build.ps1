$ErrorActionPreference = "Stop"
Push-Location (Join-Path $PSScriptRoot "Standard")
try {
    & .\runtime\python.exe -I -B -X utf8 -m tools.release
    if ($LASTEXITCODE -ne 0) { throw "Standard package verification failed." }
} finally { Pop-Location }
