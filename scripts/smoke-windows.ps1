$ErrorActionPreference = 'Stop'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$folder = Join-Path (Get-Location) 'release/SvoyKrug-win32-x64'
$process = Start-Process (Join-Path $folder 'SvoyKrug.exe') -WorkingDirectory $folder -PassThru
try {
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        if ($process.HasExited) { throw "EXE exited before starting the server: $($process.ExitCode)" }
        try {
            $health = Invoke-RestMethod 'http://127.0.0.1:3000/api/health' -TimeoutSec 2
            if ($health.ok -and $health.version -eq $version) { $ready = $true; break }
        } catch { }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw "Packaged EXE did not start version $version" }
    $gamePageResponse = Invoke-WebRequest 'http://127.0.0.1:3000/' -TimeoutSec 5
    if ($gamePageResponse.StatusCode -ne 200 -or $gamePageResponse.Content -notmatch '/assets/index-') { throw 'Packaged UI is unavailable' }
    $packages = Invoke-RestMethod 'http://127.0.0.1:3000/api/packages' -TimeoutSec 5
    if (-not ($packages | Where-Object { $_.id -eq 'demo' })) { throw 'Demo package missing' }
    @{
        version = $version
        commit = $env:GITHUB_SHA
        windowsExeStarted = $true
        packagedServerHealth = $health
        packagedUi = $true
        demoPackage = $true
        radminVpnTested = $false
        checkedAt = (Get-Date).ToUniversalTime().ToString('o')
    } | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $folder 'WINDOWS-CHECK.json') -Encoding utf8NoBOM
    Write-Host "Windows EXE started; UI and server version $version respond."
} finally {
    if (-not $process.HasExited) { taskkill /PID $process.Id /T /F | Out-Null }
}
