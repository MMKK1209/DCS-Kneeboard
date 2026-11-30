[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string] $PmtilesPath
)

$ErrorActionPreference = 'Stop'
$pmtiles = (Resolve-Path -LiteralPath $PmtilesPath).ProviderPath
$root = Split-Path -Parent $PSScriptRoot
$output = Join-Path $root 'build/release-maps'
$null = New-Item -ItemType Directory -Force -Path $output
$source = 'https://data.source.coop/protomaps/openstreetmap/v4.pmtiles'
$theaters = @(
    @{ Name = 'caucasus'; Bounds = '37.0,41.0,45.8,45.3' },
    @{ Name = 'sinai'; Bounds = '29.4,26.4,36.8,34.0' }
)

foreach ($theater in $theaters) {
    $filename = Join-Path $output ($theater.Name + '-protomaps.pmtiles')
    if (Test-Path -LiteralPath $filename) {
        & $pmtiles verify $filename
        if ($LASTEXITCODE -eq 0) { continue }
    }

    $temporary = $filename + '.part'
    try {
        & $pmtiles extract $source $temporary "--bbox=$($theater.Bounds)" --minzoom=6 --maxzoom=11
        if ($LASTEXITCODE -ne 0) { throw "Map extraction failed for $($theater.Name)." }
        & $pmtiles verify $temporary
        if ($LASTEXITCODE -ne 0) { throw "Map verification failed for $($theater.Name)." }
        [IO.File]::Copy($temporary, $filename, $true)
    } finally {
        [IO.File]::Delete($temporary)
    }
}
