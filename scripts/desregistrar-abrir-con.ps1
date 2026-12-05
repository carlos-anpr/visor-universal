<#
.SYNOPSIS
  Quita "Visor Universal" del submenú "Abrir con" (revierte registrar-abrir-con.ps1).

.DESCRIPTION
  Borra HKCU:\Software\Classes\Applications\visor-universal.exe y la subclave
  .<ext>\OpenWithList\visor-universal.exe de cada extensión. Las claves
  OpenWithList y .<ext> solo se eliminan si quedan completamente vacías
  (sin valores ni subclaves), así que nunca se borra nada de otros programas
  ni se altera el programa predeterminado.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'abrir-con-comun.ps1')

function Test-ClaveVacia([string]$Ruta) {
    if (-not (Test-Path -LiteralPath $Ruta)) { return $false }
    $k = Get-Item -LiteralPath $Ruta
    return ($k.SubKeyCount -eq 0 -and $k.ValueCount -eq 0)
}

$antes = Get-AsociacionesPredeterminadas

if (Test-Path -LiteralPath $AppKey) {
    Remove-Item -LiteralPath $AppKey -Recurse -Force
}
$quitadas = 0
foreach ($ext in $Extensiones) {
    $owl = "$ClassesRoot\$ext\OpenWithList"
    if (Test-Path -LiteralPath "$owl\$ExeName") {
        Remove-Item -LiteralPath "$owl\$ExeName" -Recurse -Force
        $quitadas++
    }
    if (Test-ClaveVacia $owl) { Remove-Item -LiteralPath $owl -Force }
    if (Test-ClaveVacia "$ClassesRoot\$ext") { Remove-Item -LiteralPath "$ClassesRoot\$ext" -Force }
}

Update-ShellAsociaciones

$restos = @($Extensiones | Where-Object { Test-Path -LiteralPath "$ClassesRoot\$_\OpenWithList\$ExeName" })
if ((Test-Path -LiteralPath $AppKey) -or $restos.Count) {
    Write-Error "No se pudo eliminar todo: $AppKey / $($restos -join ', ')"
    exit 1
}
$cambiadas = @(Compare-Asociaciones $antes (Get-AsociacionesPredeterminadas))
if ($cambiadas.Count) {
    Write-Error "¡Cambió la asociación predeterminada de: $($cambiadas -join '; ')!"
    exit 1
}
Write-Host "OK: '$FriendlyName' quitado de 'Abrir con' ($quitadas extensiones). Asociaciones predeterminadas sin cambios."
