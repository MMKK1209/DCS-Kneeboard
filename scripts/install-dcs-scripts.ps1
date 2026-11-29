# Copies the EFB scripts into each existing DCS user profile.
[CmdletBinding(SupportsShouldProcess)]
param(
    [string] $SavedGamesPath = (Join-Path $env:USERPROFILE 'Saved Games')
)

$ErrorActionPreference = 'Stop'
$source = Join-Path (Split-Path -Parent $PSScriptRoot) 'dcs-scripts'
$profiles = @('DCS', 'DCS.openbeta') | ForEach-Object {
    $profilePath = Join-Path $SavedGamesPath $_
    if (Test-Path -LiteralPath $profilePath -PathType Container) { $profilePath }
}
if (-not $profiles) { throw "No DCS or DCS.openbeta profile found under $SavedGamesPath." }

function Assert-NotReparsePoint([string] $Path) {
    if ((Test-Path -LiteralPath $Path) -and
        ((Get-Item -Force -LiteralPath $Path).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Refusing to write through a link: $Path"
    }
}

$include = 'pcall(function() pcall(dofile, require("lfs").writedir() .. "Scripts/DCS-EFB/efb_export.lua") end) -- DCS-EFB'
foreach ($profilePath in $profiles) {
    $scripts = Join-Path $profilePath 'Scripts'
    $exportDir = Join-Path $scripts 'DCS-EFB'
    $hooksDir = Join-Path $scripts 'Hooks'
    $exportFile = Join-Path $scripts 'Export.lua'
    if (-not $PSCmdlet.ShouldProcess($scripts, 'Install DCS EFB export and hook')) { continue }

    foreach ($location in @($profilePath, $scripts, $exportDir, $hooksDir, $exportFile)) {
        Assert-NotReparsePoint $location
    }
    $null = [IO.Directory]::CreateDirectory($exportDir)
    $null = [IO.Directory]::CreateDirectory($hooksDir)
    foreach ($relative in @('DCS-EFB\transport.lua', 'DCS-EFB\efb_export.lua', 'Hooks\dcs-efb-hook.lua')) {
        $target = Join-Path $scripts $relative
        Assert-NotReparsePoint $target
        Copy-Item -LiteralPath (Join-Path $source $relative) -Destination $target -Force
    }

    $hasExport = Test-Path -LiteralPath $exportFile -PathType Leaf
    if ($hasExport) {
        $existing = [IO.File]::ReadAllBytes($exportFile)
        $encoding = [Text.Encoding]::UTF8
        if ($existing.Length -ge 2 -and $existing[0] -eq 255 -and $existing[1] -eq 254) {
            $encoding = [Text.Encoding]::Unicode
        } elseif ($existing.Length -ge 2 -and $existing[0] -eq 254 -and $existing[1] -eq 255) {
            $encoding = [Text.Encoding]::BigEndianUnicode
        }
        $decoded = $encoding.GetString($existing)
        if ($decoded -match '(?im)^[ \t]*(?!--)[^\r\n]*DCS-EFB[/\\]efb_export\.lua') {
            Write-Output "Updated EFB scripts in $scripts"
            continue
        }
        $lf = [string][char]10
        $crlf = [string][char]13 + $lf
        $newline = if ($decoded.Contains($crlf) -or -not $decoded.Contains($lf)) { $crlf } else { $lf }
        $separator = if ($decoded -and -not $decoded.EndsWith($lf)) { $newline } else { '' }
        $append = $encoding.GetBytes($separator + $include + $newline)
        $backup = $exportFile + '.' + (Get-Date -Format 'yyyyMMdd-HHmmss-fffffff') + '.bak'
        $temporary = $exportFile + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
        try {
            [IO.File]::WriteAllBytes($temporary, [byte[]] ($existing + $append))
            [IO.File]::Replace($temporary, $exportFile, $backup)
        } finally {
            if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
        }
        Write-Output "Backed up $exportFile to $backup"
    } else {
        [IO.File]::WriteAllText($exportFile, $include + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
    }
    Write-Output "Installed EFB scripts in $scripts"
}
