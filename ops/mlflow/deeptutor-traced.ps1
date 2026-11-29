# Launch the full local Potens + MLflow stack (PowerShell wrapper).
#
#   powershell -File ops\mlflow\deeptutor-traced.ps1 start
#   powershell -File ops\mlflow\deeptutor-traced.ps1 stop
#   powershell -File ops\mlflow\deeptutor-traced.ps1 status
#
# All logic lives in deeptutor-traced.sh so there is one source of truth.
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Script = (Join-Path $Here 'deeptutor-traced.sh').Replace('\', '/')

$bash = $null
$cmd = Get-Command bash -ErrorAction SilentlyContinue
if ($cmd) { $bash = $cmd.Source }

if (-not $bash) {
    $candidates = @(
        "$env:ProgramFiles\Git\bin\bash.exe",
        "${env:ProgramFiles(x86)}\Git\bin\bash.exe",
        'D:\Program Files\Git\bin\bash.exe',
        'C:\Program Files\Git\bin\bash.exe'
    )
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path $candidate)) { $bash = $candidate; break }
    }
}

if (-not $bash) {
    throw 'Git Bash not found. Install Git for Windows, or run deeptutor-traced.sh directly from Git Bash.'
}

& $bash $Script @args
exit $LASTEXITCODE
