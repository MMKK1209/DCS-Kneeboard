# Reads DCS terrain literals and copies local PDF manuals to the EFB data directory.
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string] $DcsPath,
    [string] $DataPath = (Join-Path (Split-Path -Parent $PSScriptRoot) 'data')
)

$ErrorActionPreference = 'Stop'
$DcsPath = (Resolve-Path -LiteralPath $DcsPath).ProviderPath
$DataPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($DataPath)
$culture = [Globalization.CultureInfo]::InvariantCulture
$utf8 = [Text.UTF8Encoding]::new($false)
$numeric = '[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?'
$quoted = '(?:"(?:\\.|[^"\\])*"|''(?:\\.|[^''\\])*'')'
$tokenPattern = $quoted + '|--\[(?<level>=*)\[(?s:.*?)\]\k<level>\]|--[^\r\n]*|[{}]'

function Get-NumberField([string] $Record, [string] $Name) {
    $field = [regex]::Match($Record, '\b' + $Name + '\s*=\s*(' + $numeric + ')\b')
    if ($field.Success) { [double]::Parse($field.Groups[1].Value, $culture) }
}

function Get-StringField([string] $Record, [string] $Name) {
    $field = [regex]::Match($Record, '\b' + $Name + '\s*=\s*(?:_\s*\(\s*)?(' + $quoted + ')')
    if ($field.Success) {
        $literal = $field.Groups[1].Value
        $literal.Substring(1, $literal.Length - 2) -replace '\\(["''\\])', '$1'
    }
}

function Read-Beacons([string] $Text) {
    # Remove comments at token boundaries and keep quoted braces out of the table stack.
    $tokens = [regex]::Matches($Text, $tokenPattern)
    $clean = [Text.StringBuilder]::new($Text)
    foreach ($token in $tokens) {
        if ($token.Value.StartsWith('--')) {
            $null = $clean.Remove($token.Index, $token.Length).Insert($token.Index, ' ' * $token.Length)
        }
    }
    $contents = $clean.ToString()
    $stack = [Collections.Generic.Stack[int]]::new()
    $ids = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($token in $tokens) {
        if ($token.Value -eq '{') {
            $stack.Push($token.Index)
            continue
        }
        if ($token.Value -ne '}' -or $stack.Count -eq 0) { continue }
        $start = $stack.Pop()
        # Parse only a beacon record, never an enclosing list of records.
        $record = $contents.Substring($start + 1, $token.Index - $start - 1)
        if ($record -notmatch '^\s*(?:display_name|beaconId|type|callsign|position|positionGeo|channel|frequency)\s*=') {
            continue
        }
        $id = Get-StringField $record 'beaconId'
        $geo = [regex]::Match($record, '\bpositionGeo\s*=\s*\{([^{}]+)\}')
        if (-not $geo.Success -or -not $id) { continue }
        $lat = Get-NumberField $geo.Groups[1].Value 'latitude'
        $lon = Get-NumberField $geo.Groups[1].Value 'longitude'
        if ($null -eq $lat -or $null -eq $lon -or [Math]::Abs($lat) -gt 90 -or
            [Math]::Abs($lon) -gt 180 -or -not $ids.Add($id)) { continue }
        $name = Get-StringField $record 'display_name'
        $type = [regex]::Match($record, '\btype\s*=\s*(\w+)').Groups[1].Value
        $position = [regex]::Match($record, '\bposition\s*=\s*\{\s*' + $numeric + '\s*,\s*(' + $numeric + ')')
        $elevation = if ($position.Success) { [double]::Parse($position.Groups[1].Value, $culture) }
        [ordered] @{
            id = $id
            name = $(if ($name) { $name } else { $id })
            type = $type -replace '^BEACON_TYPE_', ''
            lat = $lat
            lon = $lon
            elevationMeters = $elevation
            callsign = Get-StringField $record 'callsign'
            frequencyHz = Get-NumberField $record 'frequency'
            channel = Get-NumberField $record 'channel'
            directionDcsDeg = Get-NumberField $record 'direction'
        }
    }
}

$terrainDir = Join-Path $DcsPath 'Mods\terrains'
$manualDir = Join-Path $DcsPath 'Mods\aircraft\F-16C\Doc'
if (-not (Test-Path -LiteralPath $terrainDir -PathType Container) -and
    -not (Test-Path -LiteralPath $manualDir -PathType Container)) {
    throw "No DCS terrain or F-16C manuals directory found under $DcsPath."
}
$output = Join-Path $DataPath 'theaters'
foreach ($theater in @('Caucasus', 'Sinai')) {
    $inputFile = Join-Path $terrainDir "$theater\Beacons.lua"
    if (-not (Test-Path -LiteralPath $inputFile -PathType Leaf)) {
        Write-Warning "Missing $inputFile"
        continue
    }
    $beacons = @(Read-Beacons ([IO.File]::ReadAllText($inputFile)))
    if (-not $beacons.Count) {
        Write-Warning "No WGS84 navigation beacons found in $inputFile"
        continue
    }
    $null = [IO.Directory]::CreateDirectory($output)
    $file = Join-Path $output "$theater.json"
    $content = [ordered] @{ id = $theater; beacons = $beacons } | ConvertTo-Json -Depth 6
    [IO.File]::WriteAllText($file, $content + [Environment]::NewLine, $utf8)
    Write-Output "Imported $($beacons.Count) $theater beacons to $file"
}

if (Test-Path -LiteralPath $manualDir -PathType Container) {
    $destination = Join-Path $DataPath 'library\manuals'
    $null = [IO.Directory]::CreateDirectory($destination)
    foreach ($pdf in Get-ChildItem -LiteralPath $manualDir -Filter '*.pdf' -File) {
        Copy-Item -LiteralPath $pdf.FullName -Destination (Join-Path $destination $pdf.Name) -Force
        Write-Output "Imported $($pdf.Name)"
    }
} else {
    Write-Warning "Missing $manualDir"
}
