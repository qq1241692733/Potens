# Launch the full local Potens + MLflow stack (PowerShell wrapper).
#
#   powershell -File ops\mlflow\deeptutor-traced.ps1 start
#   powershell -File ops\mlflow\deeptutor-traced.ps1 stop
#   powershell -File ops\mlflow\deeptutor-traced.ps1 status
#
# The frontend runs in PRODUCTION mode by default (built once, then served
# fast). Set FRONTEND_MODE=dev for the hot-reload dev server instead.
# `start` launches every service in the background (idempotent), then streams
# all four logs into this console with [service] prefixes until Ctrl+C.
# Ctrl+C only detaches the log view; the services keep running.
# All logic lives in deeptutor-traced.sh so there is one source of truth.
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Script = (Join-Path $Here 'deeptutor-traced.sh').Replace('\', '/')

$bash = $null

# Prefer known Git Bash locations first: Get-Command bash may resolve to
# C:\Windows\System32\bash.exe (the WSL stub), which fails hard when no WSL
# distro is installed ("没有已安装的分发").
$candidates = @(
    'D:\Program Files\Git\bin\bash.exe',
    "$env:ProgramFiles\Git\bin\bash.exe",
    "${env:ProgramFiles(x86)}\Git\bin\bash.exe",
    'C:\Program Files\Git\bin\bash.exe'
)
foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path $candidate)) { $bash = $candidate; break }
}

if (-not $bash) {
    $cmd = Get-Command bash -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -notlike '*System32*') { $bash = $cmd.Source }
}

if (-not $bash) {
    throw 'Git Bash not found. Install Git for Windows, or run deeptutor-traced.sh directly from Git Bash.'
}

& $bash $Script @args
exit $LASTEXITCODE
