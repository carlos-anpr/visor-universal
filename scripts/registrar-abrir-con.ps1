<#
.SYNOPSIS
  Añade "Visor Universal" al submenú "Abrir con" del Explorador de Windows.

.DESCRIPTION
  Escribe SOLO en HKCU:\Software\Classes (no requiere administrador):
    - Applications\visor-universal.exe  (FriendlyAppName, DefaultIcon, shell\open\command, SupportedTypes)
    - .<ext>\OpenWithList\visor-universal.exe  para cada extensión soportada
  NUNCA toca el valor (Default) de .<ext>, ni UserChoice, ni ningún ProgID:
  el programa predeterminado de cada extensión queda exactamente igual.
  Al terminar comprueba que la asociación predeterminada efectiva de cada
  extensión es la misma que antes y refresca el Shell (SHChangeNotify).

.PARAMETER ExePath
  Ruta del ejecutable. Por defecto: <repo>\target\release\visor-universal.exe

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\registrar-abrir-con.ps1
#>
[CmdletBinding()]
param(
    [string]$ExePath
)

$ErrorActionPreference = 'Stop'
if (-not $ExePath) { $ExePath = Join-Path $PSScriptRoot '..\target\release\visor-universal.exe' }
. (Join-Path $PSScriptRoot 'abrir-con-comun.ps1')

if (-not (Test-Path -LiteralPath $ExePath -PathType Leaf)) {
    throw "No existe el ejecutable «$ExePath». Compila con 'cargo tauri build' / 'cargo build --release' o pasa -ExePath."
}
$exe = (Resolve-Path -LiteralPath $ExePath).ProviderPath

# Instantánea de las asociaciones predeterminadas ANTES de tocar nada.
$antes = Get-AsociacionesPredeterminadas

# 1) Applications\visor-universal.exe
$app = $AppKey
New-Item -Path $app -Force | Out-Null
Set-ItemProperty -LiteralPath $app -Name 'FriendlyAppName' -Value $FriendlyName
New-Item -Path "$app\DefaultIcon" -Force | Out-Null
Set-ItemProperty -LiteralPath "$app\DefaultIcon" -Name '(default)' -Value "$exe,0"
New-Item -Path "$app\shell\open\command" -Force | Out-Null
Set-ItemProperty -LiteralPath "$app\shell\open" -Name 'FriendlyAppName' -Value $FriendlyName
Set-ItemProperty -LiteralPath "$app\shell\open\command" -Name '(default)' -Value "`"$exe`" `"%1`""
if (Test-Path -LiteralPath "$app\SupportedTypes") { Remove-Item -LiteralPath "$app\SupportedTypes" -Recurse -Force }
New-Item -Path "$app\SupportedTypes" -Force | Out-Null
foreach ($ext in $Extensiones) {
    New-ItemProperty -LiteralPath "$app\SupportedTypes" -Name $ext -Value '' -PropertyType String -Force | Out-Null
}

# 2) .<ext>\OpenWithList\visor-universal.exe  (solo se crean subclaves; no se escribe ningún valor en .<ext>)
foreach ($ext in $Extensiones) {
    New-Item -Path "$ClassesRoot\$ext\OpenWithList\$ExeName" -Force | Out-Null
}

# 3) Refrescar el Shell.
Update-ShellAsociaciones

# 4) Verificación.
$errores = @()
$fn = (Get-ItemProperty -LiteralPath $app -Name FriendlyAppName -ErrorAction SilentlyContinue).FriendlyAppName
if ($fn -ne $FriendlyName) { $errores += "FriendlyAppName no quedó registrado" }
$cmd = (Get-ItemProperty -LiteralPath "$app\shell\open\command").'(default)'
if ($cmd -ne "`"$exe`" `"%1`"") { $errores += "shell\open\command incorrecto: $cmd" }
$faltan = @($Extensiones | Where-Object { -not (Test-Path -LiteralPath "$ClassesRoot\$_\OpenWithList\$ExeName") })
if ($faltan.Count) { $errores += "Falta OpenWithList en: $($faltan -join ', ')" }
$despues = Get-AsociacionesPredeterminadas
$cambiadas = @(Compare-Asociaciones $antes $despues)
if ($cambiadas.Count) { $errores += "¡Cambió la asociación predeterminada de: $($cambiadas -join '; ')!" }

if ($errores.Count) {
    $errores | ForEach-Object { Write-Error $_ -ErrorAction Continue }
    exit 1
}
Write-Host "OK: '$FriendlyName' añadido a 'Abrir con' para $($Extensiones.Count) extensiones."
Write-Host "    Ejecutable: $exe"
Write-Host "    Asociaciones predeterminadas sin cambios ($($despues.Count) comprobadas)."
