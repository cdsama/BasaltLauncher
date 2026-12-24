param([Parameter(Mandatory = $true)][string]$Plan)

$ErrorActionPreference = 'Stop'
$planData = Get-Content -LiteralPath $Plan -Raw -Encoding UTF8 | ConvertFrom-Json
$root = [IO.Path]::GetFullPath($planData.root)
$work = [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($Plan))
$token = [IO.Path]::GetFileName($work)
if ($token -notmatch '^\.basalt-launcher-update-[a-z0-9]{6,32}$' -or
    -not [string]::Equals([IO.Directory]::GetParent($work).FullName, $root, 'OrdinalIgnoreCase')) {
    throw 'Invalid update directory.'
}
$payload = Join-Path $work 'payload'
$backup = Join-Path $work 'backup'
$executable = Join-Path $root 'BasaltLauncher.exe'
$newProcess = $null
$stopped = $false
$backedUp = [Collections.Generic.List[object]]::new()
$installed = [Collections.Generic.List[object]]::new()
$known = @{}

function Resolve-File([string]$Base, [string]$Relative) {
    $path = [IO.Path]::GetFullPath([IO.Path]::Combine($Base, $Relative))
    if (-not $path.StartsWith($Base.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'A file is outside the update directory.'
    }
    return $path
}

function Assert-DirectoryChain([string]$Path) {
    $parent = [IO.Path]::GetDirectoryName($Path)
    while ($parent -and -not [string]::Equals($parent, $root, 'OrdinalIgnoreCase')) {
        $item = Get-Item -LiteralPath $parent -Force -ErrorAction SilentlyContinue
        if ($item -and ((-not $item.PSIsContainer) -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint))) {
            throw ('Invalid install directory: ' + $parent)
        }
        $parent = [IO.Path]::GetDirectoryName($parent)
    }
}

function Move-UpdateFile([string]$Source, [string]$Destination) {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Destination))
    for ($try = 0; ; $try++) {
        try {
            [IO.File]::Move($Source, $Destination)
            return
        } catch [IO.IOException] {
            if ($try -ge 20) { throw }
            Start-Sleep -Milliseconds 250
        }
    }
}

function Read-Sha256([string]$Path) {
    $hasher = [Security.Cryptography.SHA256]::Create()
    try {
        $stream = [IO.File]::OpenRead($Path)
        try { return [BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-', '') }
        finally { $stream.Dispose() }
    } finally { $hasher.Dispose() }
}

function Save-Result([string]$State, [string]$Detail, [string]$Recovery = '') {
    try {
        $result = @{ status = $State; version = $planData.version; detail = $Detail; recovery = $Recovery }
        [IO.File]::WriteAllText($planData.resultFile, ($result | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))
    } catch { Write-Output $_.Exception.Message }
}

try {
    [IO.File]::WriteAllText((Join-Path $work 'waiting'), 'ready')
    $old = Get-Process -Id $planData.pid -ErrorAction SilentlyContinue
    if ($old -and -not $old.WaitForExit(180000)) { throw 'The current application did not close in time.' }
    $stopped = $true

    foreach ($relative in $planData.oldFiles) {
        $target = Resolve-File $root $relative
        Assert-DirectoryChain $target
        $item = Get-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint))) {
            throw ('An installed file is a link or directory: ' + $relative)
        }
        $known[$relative] = $item
    }
    foreach ($file in $planData.files) {
        $source = Resolve-File $payload $file.path
        $target = Resolve-File $root $file.path
        Assert-DirectoryChain $target
        if (-not $known.ContainsKey($file.path) -and (Get-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue)) {
            throw ('A new file would replace an unrelated file: ' + $file.path)
        }
        $item = Get-Item -LiteralPath $source -Force
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            $item.Length -ne $file.size -or (Read-Sha256 $source) -ine $file.sha256) {
            throw ('Staged file verification failed: ' + $file.path)
        }
    }

    $oldOrder = $planData.oldFiles | Sort-Object { if ($_ -ieq 'BasaltLauncher.exe') { 0 } else { 1 } }
    foreach ($relative in $oldOrder) {
        if (-not $known[$relative]) { continue }
        $target = Resolve-File $root $relative
        $saved = Resolve-File $backup $relative
        Move-UpdateFile $target $saved
        $backedUp.Add(@{ target = $target; saved = $saved })
    }
    $newOrder = $planData.files | Sort-Object { if ($_.path -ieq 'BasaltLauncher.exe') { 1 } else { 0 } }
    foreach ($file in $newOrder) {
        $target = Resolve-File $root $file.path
        $source = Resolve-File $payload $file.path
        Move-UpdateFile $source $target
        $installed.Add(@{ target = $target; source = $source })
    }

    $newProcess = Start-Process -FilePath $executable -ArgumentList ('--basalt-launcher-update-ready=' + $token) -WorkingDirectory $root -PassThru
    $deadline = [DateTime]::UtcNow.AddSeconds(75)
    $ready = Join-Path $work 'ready'
    while ($true) {
        if ($newProcess.HasExited) {
            throw ('The new launcher exited before startup confirmation. Exit code ' + $newProcess.ExitCode)
        }
        if ([DateTime]::UtcNow -gt $deadline) {
            throw 'Launcher startup confirmation timed out. See launcher-update-startup.log.'
        }
        if ((Test-Path -LiteralPath $ready -PathType Leaf) -and [IO.File]::ReadAllText($ready) -eq $planData.version) { break }
        Start-Sleep -Milliseconds 250
    }
    Save-Result 'updated' ''
} catch {
    $reason = $_.Exception.Message
    if ($newProcess -and -not $newProcess.HasExited) {
        $taskkill = Join-Path $env:SystemRoot 'System32\taskkill.exe'
        & $taskkill /PID $newProcess.Id /T /F | Out-Null
        [void]$newProcess.WaitForExit(5000)
    }
    $rollbackFailed = $false
    for ($index = $installed.Count - 1; $index -ge 0; $index--) {
        try { Move-UpdateFile $installed[$index].target $installed[$index].source }
        catch { $rollbackFailed = $true }
    }
    for ($index = $backedUp.Count - 1; $index -ge 0; $index--) {
        try { Move-UpdateFile $backedUp[$index].saved $backedUp[$index].target }
        catch { $rollbackFailed = $true }
    }
    if ($rollbackFailed) {
        Save-Result 'recovery' $reason $work
        exit 1
    }
    Save-Result 'failed' $reason
    if ($stopped -and (Test-Path -LiteralPath $executable -PathType Leaf)) {
        Start-Process -FilePath $executable -WorkingDirectory $root
    }
}
try { [IO.Directory]::Delete($work, $true) } catch { Write-Output $_.Exception.Message }
