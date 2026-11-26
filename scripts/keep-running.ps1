$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
$node = Join-Path $project 'data/runtime/node.exe'
$server = Join-Path $project 'server.js'
$mutex = [System.Threading.Mutex]::new($false, 'Global\ByAirRequestsSupervisor')
try {
    try { $ownsMutex = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $ownsMutex = $true }
    if (-not $ownsMutex) { exit }
    Set-Location -LiteralPath $project
    while ($true) {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:4180/api/account' -TimeoutSec 5
            if ($response.StatusCode -eq 200) {
                Start-Sleep -Seconds 15
                continue
            }
        } catch { }
        try {
            $process = Start-Process -FilePath $node -ArgumentList ('"' + $server + '"') -WorkingDirectory $project -WindowStyle Hidden -RedirectStandardOutput (Join-Path $project 'server.log') -RedirectStandardError (Join-Path $project 'server-error.log') -PassThru
            $process.WaitForExit()
        } catch {
            Add-Content -LiteralPath (Join-Path $project 'data/supervisor.log') -Value ("{0} {1}" -f (Get-Date), $_.Exception.Message)
        }
        Start-Sleep -Seconds 5
    }
} finally {
    if ($ownsMutex) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
